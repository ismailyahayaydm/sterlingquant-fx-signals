import {
  PAIR_SPECS,
  PAIRS,
  QUOTE_TIMEOUT_MS,
  TD_MAX_DAILY_CALLS,
  TD_STAGGER_MS,
  pipsToPrice,
  priceToPips,
  roundPrice,
} from './constants.js';
import { readJsonFile, writeJsonFile } from './storage.js';
import type {
  Candle,
  LiveQuote,
  PairSymbol,
  QuoteSource,
  Timeframe,
} from '../src/types/trading.js';

interface OhlcStore {
  candles: Record<PairSymbol, Record<Timeframe, Candle[]>>;
  quotes: Partial<Record<PairSymbol, LiveQuote>>;
  lastHydratedAt: number;
}

const TIMEFRAME_MS: Record<Timeframe, number> = {
  M5: 5 * 60 * 1000,
  M15: 15 * 60 * 1000,
  H1: 60 * 60 * 1000,
  H4: 4 * 60 * 60 * 1000,
};

const EMPTY_CANDLES = (): Record<Timeframe, Candle[]> => ({
  M5: [],
  M15: [],
  H1: [],
  H4: [],
});

const store: OhlcStore = {
  candles: {
    'GBP/USD': EMPTY_CANDLES(),
    'EUR/USD': EMPTY_CANDLES(),
    'USD/JPY': EMPTY_CANDLES(),
    'USD/CAD': EMPTY_CANDLES(),
    'AUD/USD': EMPTY_CANDLES(),
  },
  quotes: {},
  lastHydratedAt: 0,
};

let tdCallsToday = 0;
let tdDateStr = '';
let tdCooldownUntil: number | null = null;
let tdLastCallAt = 0;
let tdQueueRunning = false;
let primaryFeedSource: string = 'SWISSQUOTE';

export function getFeedHealth() {
  return {
    primarySource: primaryFeedSource,
    twelveDataConfigured: Boolean(process.env.TWELVEDATA_API_KEY?.trim()),
    twelveDataCallsToday: tdCallsToday,
    twelveDataCooldownUntil: tdCooldownUntil,
  };
}

export function getCandlesForPair(pair: PairSymbol, timeframe: Timeframe): Candle[] {
  return store.candles[pair][timeframe];
}

export function getAllCandlesForPair(pair: PairSymbol): Record<Timeframe, Candle[]> {
  return store.candles[pair];
}

export function getLatestQuote(pair: PairSymbol): LiveQuote | undefined {
  return store.quotes[pair];
}

export function hydrateCacheFromDisk(): void {
  const cached = readJsonFile<{
    candles?: Record<PairSymbol, Record<Timeframe, Candle[]>>;
    quotes?: Partial<Record<PairSymbol, LiveQuote>>;
    lastHydratedAt?: number;
  }>('ohlc-cache.json', {});

  if (cached.candles) {
    for (const pair of PAIRS) {
      if (cached.candles[pair]) {
        for (const tf of ['M5', 'M15', 'H1', 'H4'] as Timeframe[]) {
          if (Array.isArray(cached.candles[pair][tf]) && cached.candles[pair][tf].length > 0) {
            store.candles[pair][tf] = cached.candles[pair][tf];
          }
        }
      }
    }
  }
  if (cached.quotes) {
    for (const pair of PAIRS) {
      if (cached.quotes[pair]) {
        store.quotes[pair] = cached.quotes[pair];
      }
    }
  }
  if (cached.lastHydratedAt) {
    store.lastHydratedAt = cached.lastHydratedAt;
  }
}

export function persistOhlcCache(): void {
  const trimmed: Record<string, Record<string, Candle[]>> = {};
  for (const pair of PAIRS) {
    trimmed[pair] = {
      M5: store.candles[pair].M5.slice(-1800),
      M15: store.candles[pair].M15.slice(-1500),
      H1: store.candles[pair].H1.slice(-1000),
      H4: store.candles[pair].H4.slice(-600),
    };
  }
  writeJsonFile('ohlc-cache.json', {
    candles: trimmed,
    quotes: store.quotes,
    lastHydratedAt: store.lastHydratedAt,
  });
}

// Programmatic H1 -> H4 resampling aligned to 4-hour UTC boundaries
export function resampleH1ToH4(h1Bars: Candle[]): Candle[] {
  if (!h1Bars.length) return [];
  const buckets = new Map<number, Candle>();
  const h4Ms = TIMEFRAME_MS.H4;

  for (const bar of h1Bars) {
    const bucketTime = Math.floor(bar.time / h4Ms) * h4Ms;
    const existing = buckets.get(bucketTime);
    if (!existing) {
      buckets.set(bucketTime, {
        time: bucketTime,
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
        volume: bar.volume ?? 0,
      });
    } else {
      existing.high = Math.max(existing.high, bar.high);
      existing.low = Math.min(existing.low, bar.low);
      existing.close = bar.close;
      existing.volume = (existing.volume ?? 0) + (bar.volume ?? 0);
    }
  }

  return Array.from(buckets.values()).sort((a, b) => a.time - b.time);
}

// Update forming M5, M15, H1, and H4 candles continuously on every live spot tick
export function updateLiveFormingCandle(pair: PairSymbol, quote: LiveQuote): void {
  const price = quote.mid;
  if (!Number.isFinite(price) || price <= 0) return;

  for (const tf of ['M5', 'M15', 'H1', 'H4'] as Timeframe[]) {
    const tfMs = TIMEFRAME_MS[tf];
    const barOpenTime = Math.floor(quote.timestamp / tfMs) * tfMs;
    const series = store.candles[pair][tf];

    if (series.length === 0) {
      series.push({
        time: barOpenTime,
        open: price,
        high: price,
        low: price,
        close: price,
        volume: 1,
      });
      continue;
    }

    const last = series[series.length - 1];
    if (last.time === barOpenTime) {
      last.high = Math.max(last.high, price);
      last.low = Math.min(last.low, price);
      last.close = price;
      last.volume = (last.volume ?? 0) + 1;
    } else if (barOpenTime > last.time) {
      series.push({
        time: barOpenTime,
        open: last.close,
        high: Math.max(last.close, price),
        low: Math.min(last.close, price),
        close: price,
        volume: 1,
      });
      // Keep memory bounded
      const maxLen = tf === 'M5' ? 6000 : tf === 'M15' ? 5500 : tf === 'H1' ? 3000 : 1200;
      if (series.length > maxLen) {
        series.splice(0, series.length - maxLen);
      }
    }
  }
}

function buildQuoteFromMid(pair: PairSymbol, mid: number, source: QuoteSource, timestamp: number, changePct?: number): LiveQuote {
  const spec = PAIR_SPECS[pair];
  const halfSpread = pipsToPrice(pair, spec.defaultSpreadPips / 2);
  const bid = roundPrice(pair, mid - halfSpread);
  const ask = roundPrice(pair, mid + halfSpread);
  return {
    pair,
    bid,
    ask,
    mid: roundPrice(pair, mid),
    spreadPips: Number(priceToPips(pair, ask - bid).toFixed(2)),
    source,
    timestamp,
    changePct,
  };
}

// 1. Primary: Swissquote Public BBO Feed
async function fetchSwissquoteBbo(pair: PairSymbol): Promise<LiveQuote | null> {
  const spec = PAIR_SPECS[pair];
  const url = `https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/${spec.swissquotePath}`;
  const res = await fetch(url, {
    signal: AbortSignal.timeout(QUOTE_TIMEOUT_MS),
    headers: { 'User-Agent': 'SterlingQuant/1.0' },
  });
  if (!res.ok) return null;

  const data = (await res.json()) as Array<{
    topo?: { platform?: string; server?: string };
    spreadProfilePrices?: Array<{
      spreadProfile?: string;
      bid?: number;
      ask?: number;
    }>;
    ts?: number;
  }>;

  if (!Array.isArray(data) || data.length === 0) return null;

  const preferredOrder = ['elite', 'prime', 'premium', 'standard'];
  let bestBid = 0;
  let bestAsk = 0;
  let bestRank = 99;

  for (const entry of data) {
    for (const profile of entry.spreadProfilePrices ?? []) {
      const name = (profile.spreadProfile || '').toLowerCase();
      const rank = preferredOrder.indexOf(name);
      const effectiveRank = rank === -1 ? 50 : rank;
      if (
        typeof profile.bid === 'number' &&
        typeof profile.ask === 'number' &&
        profile.bid > 0 &&
        profile.ask > profile.bid &&
        effectiveRank < bestRank
      ) {
        bestRank = effectiveRank;
        bestBid = profile.bid;
        bestAsk = profile.ask;
      }
    }
  }

  if (bestBid <= 0 || bestAsk <= 0) return null;
  const mid = (bestBid + bestAsk) / 2;
  const spreadPips = Number(priceToPips(pair, bestAsk - bestBid).toFixed(2));
  return {
    pair,
    bid: roundPrice(pair, bestBid),
    ask: roundPrice(pair, bestAsk),
    mid: roundPrice(pair, mid),
    spreadPips,
    source: 'SWISSQUOTE',
    timestamp: Date.now(),
  };
}

// 2. Secondary: TradingView Forex Scanner
async function fetchTradingViewSpots(missingPairs: PairSymbol[]): Promise<Partial<Record<PairSymbol, LiveQuote>>> {
  const result: Partial<Record<PairSymbol, LiveQuote>> = {};
  if (missingPairs.length === 0) return result;

  const tickers = missingPairs.map((p) => PAIR_SPECS[p].tradingViewSymbol);
  const res = await fetch('https://scanner.tradingview.com/forex/scan', {
    method: 'POST',
    signal: AbortSignal.timeout(QUOTE_TIMEOUT_MS),
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'SterlingQuant/1.0',
    },
    body: JSON.stringify({
      symbols: { tickers, query: { types: [] } },
      columns: ['close', 'bid', 'ask', 'change'],
    }),
  });

  if (!res.ok) return result;
  const json = (await res.json()) as {
    data?: Array<{ s?: string; d?: Array<number | null> }>;
  };

  const now = Date.now();
  for (const row of json.data ?? []) {
    const pair = missingPairs.find((p) => PAIR_SPECS[p].tradingViewSymbol === row.s);
    if (!pair || !Array.isArray(row.d)) continue;
    const [close, bidRaw, askRaw, change] = row.d;
    if (typeof bidRaw === 'number' && typeof askRaw === 'number' && bidRaw > 0 && askRaw >= bidRaw) {
      const mid = (bidRaw + askRaw) / 2;
      result[pair] = {
        pair,
        bid: roundPrice(pair, bidRaw),
        ask: roundPrice(pair, askRaw),
        mid: roundPrice(pair, mid),
        spreadPips: Number(priceToPips(pair, askRaw - bidRaw).toFixed(2)),
        source: 'TRADINGVIEW',
        timestamp: now,
        changePct: typeof change === 'number' ? Number(change.toFixed(3)) : undefined,
      };
    } else if (typeof close === 'number' && close > 0) {
      result[pair] = buildQuoteFromMid(
        pair,
        close,
        'TRADINGVIEW',
        now,
        typeof change === 'number' ? Number(change.toFixed(3)) : undefined
      );
    }
  }
  return result;
}

// 3. Tertiary: Yahoo Finance 1-minute chart API
async function fetchYahoo1mSpot(pair: PairSymbol): Promise<LiveQuote | null> {
  const spec = PAIR_SPECS[pair];
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(spec.yahooSymbol)}?interval=1m&range=1d`;
  const res = await fetch(url, {
    signal: AbortSignal.timeout(QUOTE_TIMEOUT_MS),
    headers: { 'User-Agent': 'Mozilla/5.0' },
  });
  if (!res.ok) return null;
  const json = (await res.json()) as {
    chart?: {
      result?: Array<{
        meta?: { regularMarketPrice?: number; chartPreviousClose?: number };
        indicators?: { quote?: Array<{ close?: Array<number | null> }> };
      }>;
    };
  };
  const r = json.chart?.result?.[0];
  if (!r) return null;
  let price = r.meta?.regularMarketPrice;
  if (!price || !Number.isFinite(price)) {
    const closes = r.indicators?.quote?.[0]?.close ?? [];
    for (let i = closes.length - 1; i >= 0; i--) {
      if (typeof closes[i] === 'number' && (closes[i] as number) > 0) {
        price = closes[i] as number;
        break;
      }
    }
  }
  if (!price || !Number.isFinite(price) || price <= 0) return null;
  const prev = r.meta?.chartPreviousClose;
  const changePct = prev && prev > 0 ? Number((((price - prev) / prev) * 100).toFixed(3)) : undefined;
  return buildQuoteFromMid(pair, price, 'YAHOO', Date.now(), changePct);
}

// 4. Quaternary: Frankfurter Public Spot API
async function fetchFrankfurterSpots(missingPairs: PairSymbol[]): Promise<Partial<Record<PairSymbol, LiveQuote>>> {
  const result: Partial<Record<PairSymbol, LiveQuote>> = {};
  if (missingPairs.length === 0) return result;

  const res = await fetch('https://api.frankfurter.app/latest?from=USD&to=GBP,EUR,JPY,CAD,AUD', {
    signal: AbortSignal.timeout(QUOTE_TIMEOUT_MS),
    headers: { 'User-Agent': 'SterlingQuant/1.0' },
  });
  if (!res.ok) return result;
  const json = (await res.json()) as { rates?: Record<string, number> };
  const rates = json.rates;
  if (!rates) return result;

  const now = Date.now();
  for (const pair of missingPairs) {
    let mid = 0;
    if (pair === 'GBP/USD' && rates.GBP) mid = 1 / rates.GBP;
    else if (pair === 'EUR/USD' && rates.EUR) mid = 1 / rates.EUR;
    else if (pair === 'AUD/USD' && rates.AUD) mid = 1 / rates.AUD;
    else if (pair === 'USD/JPY' && rates.JPY) mid = rates.JPY;
    else if (pair === 'USD/CAD' && rates.CAD) mid = rates.CAD;

    if (mid > 0 && Number.isFinite(mid)) {
      result[pair] = buildQuoteFromMid(pair, mid, 'FRANKFURTER', now);
    }
  }
  return result;
}

// Strict 4-tier fallback cascade with 2.2s timeouts
export async function fetchLiveInterbankSpots(): Promise<Record<PairSymbol, LiveQuote>> {
  const quotes: Partial<Record<PairSymbol, LiveQuote>> = {};

  // Tier 1: Swissquote Public BBO Feed (parallel across 5 pairs)
  await Promise.all(
    PAIRS.map(async (pair) => {
      try {
        const q = await fetchSwissquoteBbo(pair);
        if (q) quotes[pair] = q;
      } catch {
        // Cascade to next tier
      }
    })
  );

  // Tier 2: TradingView Forex Scanner for any missing pairs
  let missing = PAIRS.filter((p) => !quotes[p]);
  if (missing.length > 0) {
    try {
      const tvQuotes = await fetchTradingViewSpots(missing);
      for (const p of missing) {
        if (tvQuotes[p]) quotes[p] = tvQuotes[p];
      }
    } catch {
      // Cascade to next tier
    }
  }

  // Tier 3: Yahoo Finance 1-minute chart API
  missing = PAIRS.filter((p) => !quotes[p]);
  if (missing.length > 0) {
    await Promise.all(
      missing.map(async (pair) => {
        try {
          const q = await fetchYahoo1mSpot(pair);
          if (q) quotes[pair] = q;
        } catch {
          // Cascade to next tier
        }
      })
    );
  }

  // Tier 4: Frankfurter public spot API
  missing = PAIRS.filter((p) => !quotes[p]);
  if (missing.length > 0) {
    try {
      const ffQuotes = await fetchFrankfurterSpots(missing);
      for (const p of missing) {
        if (ffQuotes[p]) quotes[p] = ffQuotes[p];
      }
    } catch {
      // Fallback to cached quote or latest OHLC close
    }
  }

  // Final safety: preserve last known quote or latest candle close so engine never stalls
  const now = Date.now();
  const out = {} as Record<PairSymbol, LiveQuote>;
  for (const pair of PAIRS) {
    if (quotes[pair]) {
      out[pair] = quotes[pair]!;
      store.quotes[pair] = quotes[pair]!;
    } else if (store.quotes[pair]) {
      out[pair] = { ...store.quotes[pair]!, source: 'CACHE', timestamp: now };
    } else {
      const m5 = store.candles[pair].M5;
      const lastBar = m5[m5.length - 1] ?? store.candles[pair].M15[store.candles[pair].M15.length - 1];
      const fallbackMid = lastBar?.close ?? (pair === 'USD/JPY' ? 152.5 : pair === 'USD/CAD' ? 1.39 : pair === 'GBP/USD' ? 1.27 : pair === 'EUR/USD' ? 1.06 : 0.65);
      out[pair] = buildQuoteFromMid(pair, fallbackMid, 'CACHE', now);
      store.quotes[pair] = out[pair];
    }

    updateLiveFormingCandle(pair, out[pair]);
  }

  // Track primary active source for feed health transparency
  const sourceCounts = new Map<string, number>();
  for (const pair of PAIRS) {
    const s = out[pair].source;
    sourceCounts.set(s, (sourceCounts.get(s) ?? 0) + 1);
  }
  let topSrc = 'CACHE';
  let topCount = 0;
  for (const [src, cnt] of sourceCounts.entries()) {
    if (cnt > topCount) {
      topCount = cnt;
      topSrc = src;
    }
  }
  primaryFeedSource = topSrc;

  return out;
}

// Fetch Yahoo Finance historical OHLC bars
async function fetchYahooOhlc(pair: PairSymbol, interval: '5m' | '15m' | '1h', range: string): Promise<Candle[]> {
  const spec = PAIR_SPECS[pair];
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(spec.yahooSymbol)}?interval=${interval}&range=${range}`;
  const res = await fetch(url, {
    signal: AbortSignal.timeout(6500),
    headers: { 'User-Agent': 'Mozilla/5.0' },
  });
  if (!res.ok) return [];
  const json = (await res.json()) as {
    chart?: {
      result?: Array<{
        timestamp?: number[];
        indicators?: {
          quote?: Array<{
            open?: Array<number | null>;
            high?: Array<number | null>;
            low?: Array<number | null>;
            close?: Array<number | null>;
            volume?: Array<number | null>;
          }>;
        };
      }>;
    };
  };

  const result = json.chart?.result?.[0];
  if (!result || !Array.isArray(result.timestamp)) return [];
  const q = result.indicators?.quote?.[0];
  if (!q) return [];

  const bars: Candle[] = [];
  for (let i = 0; i < result.timestamp.length; i++) {
    const ts = result.timestamp[i];
    const o = q.open?.[i];
    const h = q.high?.[i];
    const l = q.low?.[i];
    const c = q.close?.[i];
    if (
      typeof ts === 'number' &&
      typeof o === 'number' &&
      typeof h === 'number' &&
      typeof l === 'number' &&
      typeof c === 'number' &&
      o > 0 &&
      h > 0 &&
      l > 0 &&
      c > 0
    ) {
      bars.push({
        time: ts * 1000,
        open: roundPrice(pair, o),
        high: roundPrice(pair, h),
        low: roundPrice(pair, l),
        close: roundPrice(pair, c),
        volume: typeof q.volume?.[i] === 'number' ? (q.volume[i] as number) : 0,
      });
    }
  }
  return bars.sort((a, b) => a.time - b.time);
}

function mergeCandles(existing: Candle[], incoming: Candle[], maxBars: number): Candle[] {
  if (!incoming.length) return existing;
  const map = new Map<number, Candle>();
  for (const bar of existing) map.set(bar.time, bar);
  for (const bar of incoming) map.set(bar.time, bar);
  const merged = Array.from(map.values()).sort((a, b) => a.time - b.time);
  return merged.length > maxBars ? merged.slice(merged.length - maxBars) : merged;
}

// Instant Free OHLC Bootstrap: Yahoo Finance 5m (60d), 15m (5d/60d), 1h (3mo) + H1->H4 resample
export async function ensureAlternativeOhlcFallback(force = false): Promise<void> {
  const now = Date.now();
  const needsBootstrap = PAIRS.some(
    (p) =>
      store.candles[p].M5.length < 100 ||
      store.candles[p].M15.length < 100 ||
      store.candles[p].H1.length < 100 ||
      store.candles[p].H4.length < 50
  );

  if (!force && !needsBootstrap && now - store.lastHydratedAt < 5 * 60 * 1000) {
    return;
  }

  await Promise.all(
    PAIRS.map(async (pair) => {
      try {
        const [m5, m15, h1] = await Promise.all([
          fetchYahooOhlc(pair, '5m', '60d'),
          fetchYahooOhlc(pair, '15m', '60d'),
          fetchYahooOhlc(pair, '1h', '3mo'),
        ]);

        if (m5.length > 0) {
          store.candles[pair].M5 = mergeCandles(store.candles[pair].M5, m5, 6000);
        }
        if (m15.length > 0) {
          store.candles[pair].M15 = mergeCandles(store.candles[pair].M15, m15, 5000);
        }
        if (h1.length > 0) {
          store.candles[pair].H1 = mergeCandles(store.candles[pair].H1, h1, 2500);
          const h4 = resampleH1ToH4(store.candles[pair].H1);
          if (h4.length > 0) {
            store.candles[pair].H4 = mergeCandles(store.candles[pair].H4, h4, 1000);
          }
        }
      } catch (err) {
        console.warn(`[marketData] Yahoo bootstrap error for ${pair}:`, err instanceof Error ? err.message : err);
      }
    })
  );

  store.lastHydratedAt = now;
  persistOhlcCache();
}

// Staggered TwelveData Historical Enrichment Queue (strictly <= 7 req/min, 8500ms spacing, 429 cooldown)
async function fetchTwelveDataSeries(
  pair: PairSymbol,
  interval: '5min' | '15min' | '1h' | '4h',
  outputsize: number,
  apiKey: string
): Promise<Candle[]> {
  const today = new Date().toISOString().slice(0, 10);
  if (tdDateStr !== today) {
    tdDateStr = today;
    tdCallsToday = 0;
  }
  if (tdCallsToday >= TD_MAX_DAILY_CALLS) return [];
  if (tdCooldownUntil && Date.now() < tdCooldownUntil) return [];

  const elapsed = Date.now() - tdLastCallAt;
  if (elapsed < TD_STAGGER_MS) {
    await new Promise((r) => setTimeout(r, TD_STAGGER_MS - elapsed));
  }

  tdLastCallAt = Date.now();
  tdCallsToday += 1;

  const spec = PAIR_SPECS[pair];
  const url = `https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(spec.twelveDataSymbol)}&interval=${interval}&outputsize=${outputsize}&timezone=UTC&apikey=${encodeURIComponent(apiKey)}`;

  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (res.status === 429) {
    tdCooldownUntil = Date.now() + 65000;
    return [];
  }
  if (!res.ok) return [];

  const json = (await res.json()) as {
    code?: number;
    status?: string;
    values?: Array<{ datetime: string; open: string; high: string; low: string; close: string }>;
  };

  if (json.code === 429) {
    tdCooldownUntil = Date.now() + 65000;
    return [];
  }
  if (json.status === 'error' || !Array.isArray(json.values)) return [];

  const bars: Candle[] = [];
  for (const v of json.values) {
    const ts = Date.parse(v.datetime.replace(' ', 'T') + 'Z');
    const o = parseFloat(v.open);
    const h = parseFloat(v.high);
    const l = parseFloat(v.low);
    const c = parseFloat(v.close);
    if (Number.isFinite(ts) && o > 0 && h > 0 && l > 0 && c > 0) {
      bars.push({
        time: ts,
        open: roundPrice(pair, o),
        high: roundPrice(pair, h),
        low: roundPrice(pair, l),
        close: roundPrice(pair, c),
      });
    }
  }
  return bars.sort((a, b) => a.time - b.time);
}

export function triggerTwelveDataEnrichment(): void {
  const apiKey = process.env.TWELVEDATA_API_KEY?.trim();
  if (!apiKey || tdQueueRunning) return;
  if (tdCooldownUntil && Date.now() < tdCooldownUntil) return;

  tdQueueRunning = true;
  (async () => {
    try {
      const jobs: Array<{ pair: PairSymbol; tf: Timeframe; interval: '4h' | '1h' | '15min' | '5min'; outputsize: number }> = [];
      for (const pair of PAIRS) {
        jobs.push({ pair, tf: 'H4', interval: '4h', outputsize: 1000 });
        jobs.push({ pair, tf: 'H1', interval: '1h', outputsize: 2500 });
        jobs.push({ pair, tf: 'M15', interval: '15min', outputsize: 5000 });
        jobs.push({ pair, tf: 'M5', interval: '5min', outputsize: 5000 });
      }

      for (const job of jobs) {
        if (tdCooldownUntil && Date.now() < tdCooldownUntil) break;
        if (tdCallsToday >= TD_MAX_DAILY_CALLS) break;
        const bars = await fetchTwelveDataSeries(job.pair, job.interval, job.outputsize, apiKey);
        if (bars.length > 0) {
          const maxBars = job.tf === 'M5' ? 6000 : job.tf === 'M15' ? 5000 : job.tf === 'H1' ? 2500 : 1000;
          store.candles[job.pair][job.tf] = mergeCandles(store.candles[job.pair][job.tf], bars, maxBars);
        }
      }
      persistOhlcCache();
    } finally {
      tdQueueRunning = false;
    }
  })().catch(() => {
    tdQueueRunning = false;
  });
}
