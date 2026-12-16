import { NEWS_BLACKOUT_MS, PAIR_SPECS, PRE_NEWS_CANCEL_MS } from './constants.js';
import type { CurrencyCode, NewsEvent, PairSymbol, SessionName } from '../src/types/trading.js';

let cachedEvents: NewsEvent[] = [];
let lastFetchAt = 0;

const TRACKED_CURRENCIES = new Set<CurrencyCode>(['GBP', 'EUR', 'USD', 'JPY', 'CAD', 'AUD']);

function buildScheduledMacroCalendar(nowMs: number): NewsEvent[] {
  const events: NewsEvent[] = [];
  const d = new Date(nowMs);
  const dayStartUtc = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());

  // Build recurring institutional release windows for today + next 2 days (UTC)
  const templates: Array<{ dayOffset: number; hourUtc: number; minuteUtc: number; currency: CurrencyCode; title: string; impact: 'HIGH' | 'MEDIUM' }> = [
    { dayOffset: 0, hourUtc: 7, minuteUtc: 0, currency: 'GBP', title: 'UK CPI / Labor Market Release', impact: 'HIGH' },
    { dayOffset: 0, hourUtc: 10, minuteUtc: 0, currency: 'EUR', title: 'Eurozone HICP Flash Estimate', impact: 'HIGH' },
    { dayOffset: 0, hourUtc: 13, minuteUtc: 30, currency: 'USD', title: 'US Core CPI / Retail Sales', impact: 'HIGH' },
    { dayOffset: 0, hourUtc: 13, minuteUtc: 30, currency: 'CAD', title: 'Canada CPI / Employment Change', impact: 'HIGH' },
    { dayOffset: 0, hourUtc: 19, minuteUtc: 0, currency: 'USD', title: 'FOMC Rate Decision & Statement', impact: 'HIGH' },
    { dayOffset: 1, hourUtc: 0, minuteUtc: 30, currency: 'AUD', title: 'Australia Employment & RBA Bulletin', impact: 'HIGH' },
    { dayOffset: 1, hourUtc: 3, minuteUtc: 0, currency: 'JPY', title: 'BoJ Monetary Policy Statement', impact: 'HIGH' },
    { dayOffset: 1, hourUtc: 12, minuteUtc: 0, currency: 'GBP', title: 'BoE MPC Bank Rate Vote', impact: 'HIGH' },
    { dayOffset: 1, hourUtc: 13, minuteUtc: 15, currency: 'EUR', title: 'ECB Main Refinancing Rate', impact: 'HIGH' },
    { dayOffset: 1, hourUtc: 13, minuteUtc: 30, currency: 'USD', title: 'US Initial Jobless Claims & PPI', impact: 'HIGH' },
  ];

  for (const tpl of templates) {
    const ts = dayStartUtc + tpl.dayOffset * 86400000 + tpl.hourUtc * 3600000 + tpl.minuteUtc * 60000;
    const dt = new Date(ts);
    const dow = dt.getUTCDay();
    if (dow === 0 || dow === 6) continue;
    events.push({
      id: `macro_${tpl.currency}_${ts}`,
      currency: tpl.currency,
      title: tpl.title,
      impact: tpl.impact,
      timestamp: ts,
    });
  }

  return events.sort((a, b) => a.timestamp - b.timestamp);
}

export async function getNewsCalendar(forceRefresh = false): Promise<NewsEvent[]> {
  const now = Date.now();
  if (!forceRefresh && cachedEvents.length > 0 && now - lastFetchAt < 30 * 60 * 1000) {
    return cachedEvents;
  }

  try {
    const res = await fetch('https://nfs.faireconomy.media/ff_calendar_thisweek.json', {
      signal: AbortSignal.timeout(2500),
      headers: { 'User-Agent': 'SterlingQuant/1.0' },
    });
    if (res.ok) {
      const raw = (await res.json()) as Array<{
        title?: string;
        country?: string;
        date?: string;
        impact?: string;
      }>;
      if (Array.isArray(raw)) {
        const parsed: NewsEvent[] = [];
        for (const item of raw) {
          const ccy = (item.country || '').toUpperCase() as CurrencyCode;
          if (!TRACKED_CURRENCIES.has(ccy)) continue;
          const impactUpper = (item.impact || '').toUpperCase();
          if (impactUpper !== 'HIGH' && impactUpper !== 'MEDIUM') continue;
          const ts = item.date ? Date.parse(item.date) : NaN;
          if (!Number.isFinite(ts)) continue;
          parsed.push({
            id: `ff_${ccy}_${ts}_${(item.title || '').slice(0, 16).replace(/[^a-zA-Z0-9]/g, '')}`,
            currency: ccy,
            title: String(item.title || 'Economic Release').slice(0, 120),
            impact: impactUpper === 'HIGH' ? 'HIGH' : 'MEDIUM',
            timestamp: ts,
          });
        }
        if (parsed.length > 0) {
          cachedEvents = parsed.sort((a, b) => a.timestamp - b.timestamp);
          lastFetchAt = now;
          return cachedEvents;
        }
      }
    }
  } catch {
    // Fallback to deterministic macro schedule below
  }

  cachedEvents = buildScheduledMacroCalendar(now);
  lastFetchAt = now;
  return cachedEvents;
}

export function getCachedNewsCalendar(): NewsEvent[] {
  if (cachedEvents.length === 0) {
    cachedEvents = buildScheduledMacroCalendar(Date.now());
  }
  return cachedEvents;
}

export function getTradingSession(timestampMs: number): { session: SessionName; inKillzone: boolean } {
  const d = new Date(timestampMs);
  const dow = d.getUTCDay(); // 0 = Sun, 6 = Sat
  if (dow === 0 || dow === 6) {
    return { session: 'OFF_SESSION', inKillzone: false };
  }
  const hour = d.getUTCHours();
  // London Killzone: 06:00 - 12:00 GMT
  if (hour >= 6 && hour < 12) {
    return { session: 'LONDON', inKillzone: true };
  }
  // New York Killzone: 12:00 - 22:00 GMT
  if (hour >= 12 && hour < 22) {
    return { session: 'NEW_YORK', inKillzone: true };
  }
  return { session: 'OFF_SESSION', inKillzone: false };
}

export function checkNewsGuard(pair: PairSymbol, timestampMs: number, events: NewsEvent[]): {
  blocked: boolean;
  preNewsCancel: boolean;
  activeEvent: NewsEvent | null;
  detail: string;
} {
  const spec = PAIR_SPECS[pair];
  const relevantCurrencies = new Set<CurrencyCode>([spec.base, spec.quote]);

  for (const ev of events) {
    if (ev.impact !== 'HIGH' || !relevantCurrencies.has(ev.currency)) continue;
    const diff = ev.timestamp - timestampMs; // positive = upcoming
    if (Math.abs(diff) <= NEWS_BLACKOUT_MS) {
      const mins = Math.round(diff / 60000);
      const preNewsCancel = diff >= 0 && diff <= PRE_NEWS_CANCEL_MS;
      return {
        blocked: true,
        preNewsCancel,
        activeEvent: ev,
        detail: `${ev.currency} ${ev.title} (${mins >= 0 ? `in ${mins}m` : `${Math.abs(mins)}m ago`})`,
      };
    }
  }

  return {
    blocked: false,
    preNewsCancel: false,
    activeEvent: null,
    detail: 'Clear across 6 tracked currencies',
  };
}
