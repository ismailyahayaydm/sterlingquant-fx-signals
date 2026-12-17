import {
  DAILY_LOSS_LIMIT,
  DAILY_SIGNAL_CAP,
  PAIRS,
  priceToPips,
} from './constants.js';
import {
  ensureAlternativeOhlcFallback,
  fetchLiveInterbankSpots,
  getAllCandlesForPair,
  getFeedHealth,
  getLatestQuote,
  hydrateCacheFromDisk,
  triggerTwelveDataEnrichment,
} from './marketData.js';
import { checkNewsGuard, getCachedNewsCalendar, getNewsCalendar } from './newsCalendar.js';
import { readJsonFile, writeJsonFile } from './storage.js';
import { evaluatePairStrategy } from './strategyEngine.js';
import type {
  DashboardSnapshot,
  LiveQuote,
  NewsEvent,
  PairEngineState,
  PairSymbol,
  TradeSignal,
} from '../src/types/trading.js';

interface PersistedSignalsState {
  dateUtc: string;
  signalsToday: number;
  lossesToday: number;
  signals: TradeSignal[];
}

const engineState: {
  initialized: boolean;
  initPromise: Promise<void> | null;
  signals: TradeSignal[];
  dateUtc: string;
  signalsToday: number;
  lossesToday: number;
  pairStates: Partial<Record<PairSymbol, PairEngineState>>;
  lastTickAt: number;
} = {
  initialized: false,
  initPromise: null,
  signals: [],
  dateUtc: new Date().toISOString().slice(0, 10),
  signalsToday: 0,
  lossesToday: 0,
  pairStates: {},
  lastTickAt: 0,
};

type StreamListener = (snapshot: DashboardSnapshot) => void;
const listeners = new Set<StreamListener>();

export function subscribeDashboardStream(listener: StreamListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function loadSignalsFromDisk(): void {
  const today = new Date().toISOString().slice(0, 10);
  const saved = readJsonFile<PersistedSignalsState>('live-signals.json', {
    dateUtc: today,
    signalsToday: 0,
    lossesToday: 0,
    signals: [],
  });
  engineState.signals = Array.isArray(saved.signals) ? saved.signals.slice(0, 120) : [];
  if (saved.dateUtc === today) {
    engineState.dateUtc = today;
    engineState.signalsToday = saved.signalsToday ?? 0;
    engineState.lossesToday = saved.lossesToday ?? 0;
  } else {
    engineState.dateUtc = today;
    engineState.signalsToday = 0;
    engineState.lossesToday = 0;
  }
}

function persistSignalsToDisk(): void {
  writeJsonFile('live-signals.json', {
    dateUtc: engineState.dateUtc,
    signalsToday: engineState.signalsToday,
    lossesToday: engineState.lossesToday,
    signals: engineState.signals.slice(0, 120),
  });
}

function resetDailyCountersIfNewDay(nowMs: number): void {
  const today = new Date(nowMs).toISOString().slice(0, 10);
  if (engineState.dateUtc !== today) {
    engineState.dateUtc = today;
    engineState.signalsToday = 0;
    engineState.lossesToday = 0;
  }
}

function updateSignalLifecycle(
  signal: TradeSignal,
  quote: LiveQuote,
  nowMs: number,
  newsEvents: NewsEvent[]
): boolean {
  if (
    signal.status === 'TP2_HIT' ||
    signal.status === 'SL_HIT' ||
    signal.status === 'EXPIRED' ||
    signal.status === 'CANCELLED'
  ) {
    return false;
  }

  const price = signal.direction === 'BUY' ? quote.ask : quote.bid;
  const exitCheckPrice = signal.direction === 'BUY' ? quote.bid : quote.ask;
  const riskPrice = Math.abs(signal.entryPrice - signal.stopLoss);

  if (signal.status === 'PENDING') {
    // 1. Check 15m pre-news cancellation
    const newsGuard = checkNewsGuard(signal.pair, nowMs, newsEvents);
    if (newsGuard.preNewsCancel) {
      signal.status = 'CANCELLED';
      signal.closedAt = nowMs;
      return true;
    }

    // 2. Check intraday expiry window (4 hours)
    if (nowMs >= signal.expiresAt) {
      signal.status = 'EXPIRED';
      signal.closedAt = nowMs;
      return true;
    }

    // 3. Check if SL was invalidated before entry fill
    const invalidated =
      signal.direction === 'BUY' ? price <= signal.stopLoss : price >= signal.stopLoss;
    if (invalidated) {
      signal.status = 'CANCELLED';
      signal.closedAt = nowMs;
      return true;
    }

    // 4. Check FVG midpoint limit fill
    const touchedEntry =
      signal.direction === 'BUY' ? price <= signal.entryPrice : price >= signal.entryPrice;
    if (touchedEntry) {
      signal.status = 'ACTIVE';
      signal.activatedAt = nowMs;
      return true;
    }
    return false;
  }

  // ACTIVE or TP1_BE trade management
  if (signal.direction === 'BUY') {
    const unrealizedPips = priceToPips(signal.pair, exitCheckPrice - signal.entryPrice);
    signal.pnlPips = Number(unrealizedPips.toFixed(1));
    signal.rMultiple = riskPrice > 0 ? Number(((exitCheckPrice - signal.entryPrice) / riskPrice).toFixed(2)) : 0;

    if (exitCheckPrice <= signal.activeStopLoss) {
      if (signal.status === 'TP1_BE') {
        signal.status = 'TP1_BE';
        signal.pnlPips = Number((signal.riskPips * 0.75).toFixed(1)); // Partial TP1 1.5R (50%) + BE (50%)
        signal.rMultiple = 0.75;
        signal.closedAt = nowMs;
      } else {
        signal.status = 'SL_HIT';
        signal.pnlPips = -signal.riskPips;
        signal.rMultiple = -1.0;
        signal.closedAt = nowMs;
        engineState.lossesToday += 1;
      }
      return true;
    }

    if (signal.status === 'ACTIVE' && exitCheckPrice >= signal.takeProfit1) {
      signal.status = 'TP1_BE';
      signal.activeStopLoss = signal.entryPrice;
      signal.tp1HitAt = nowMs;
      return true;
    }

    if (exitCheckPrice >= signal.takeProfit2) {
      signal.status = 'TP2_HIT';
      signal.pnlPips = Number((signal.riskPips * 3.0).toFixed(1));
      signal.rMultiple = 3.0;
      signal.closedAt = nowMs;
      return true;
    }
  } else {
    const unrealizedPips = priceToPips(signal.pair, signal.entryPrice - exitCheckPrice);
    signal.pnlPips = Number(unrealizedPips.toFixed(1));
    signal.rMultiple = riskPrice > 0 ? Number(((signal.entryPrice - exitCheckPrice) / riskPrice).toFixed(2)) : 0;

    if (exitCheckPrice >= signal.activeStopLoss) {
      if (signal.status === 'TP1_BE') {
        signal.status = 'TP1_BE';
        signal.pnlPips = Number((signal.riskPips * 0.75).toFixed(1));
        signal.rMultiple = 0.75;
        signal.closedAt = nowMs;
      } else {
        signal.status = 'SL_HIT';
        signal.pnlPips = -signal.riskPips;
        signal.rMultiple = -1.0;
        signal.closedAt = nowMs;
        engineState.lossesToday += 1;
      }
      return true;
    }

    if (signal.status === 'ACTIVE' && exitCheckPrice <= signal.takeProfit1) {
      signal.status = 'TP1_BE';
      signal.activeStopLoss = signal.entryPrice;
      signal.tp1HitAt = nowMs;
      return true;
    }

    if (exitCheckPrice <= signal.takeProfit2) {
      signal.status = 'TP2_HIT';
      signal.pnlPips = Number((signal.riskPips * 3.0).toFixed(1));
      signal.rMultiple = 3.0;
      signal.closedAt = nowMs;
      return true;
    }
  }

  return false;
}

export async function ensureEngineInitialized(): Promise<void> {
  if (engineState.initialized) return;
  if (engineState.initPromise) return engineState.initPromise;

  engineState.initPromise = (async () => {
    hydrateCacheFromDisk();
    loadSignalsFromDisk();
    await Promise.all([
      ensureAlternativeOhlcFallback(),
      getNewsCalendar(),
    ]);
    triggerTwelveDataEnrichment();
    engineState.initialized = true;
  })();

  try {
    await engineState.initPromise;
  } finally {
    engineState.initPromise = null;
  }
}

export async function runEngineTick(): Promise<DashboardSnapshot> {
  await ensureEngineInitialized();
  const nowMs = Date.now();
  resetDailyCountersIfNewDay(nowMs);

  const [quotes, newsEvents] = await Promise.all([
    fetchLiveInterbankSpots(),
    getNewsCalendar().catch(() => getCachedNewsCalendar()),
  ]);

  let signalsDirty = false;

  // Update existing open signals across all 5 pairs concurrently
  for (const sig of engineState.signals) {
    if (!sig.closedAt) {
      const q = quotes[sig.pair];
      if (q && updateSignalLifecycle(sig, q, nowMs, newsEvents)) {
        signalsDirty = true;
      }
    }
  }

  // Evaluate each of the 5 pairs independently (no global USD correlation lock, no daily cap, same-direction re-entries allowed)
  for (const pair of PAIRS) {
    const quote = quotes[pair];
    const candles = getAllCandlesForPair(pair);
    const openSignalsForPair = engineState.signals.filter(
      (s) =>
        s.pair === pair &&
        !s.closedAt &&
        (s.status === 'PENDING' || s.status === 'ACTIVE' || s.status === 'TP1_BE')
    );
    const existingOpen =
      openSignalsForPair.find((s) => s.status === 'ACTIVE' || s.status === 'TP1_BE') ??
      openSignalsForPair[0] ??
      null;

    const evaluation = evaluatePairStrategy({
      pair,
      currentPrice: quote.mid,
      bidPrice: quote.bid,
      askPrice: quote.ask,
      spreadPips: quote.spreadPips,
      nowMs,
      candles,
      newsEvents,
      dailySignalsUsed: engineState.signalsToday,
      dailyLosses: engineState.lossesToday,
      existingActiveSignal: null,
      entryPolicy: 'LIVE_ADAPTIVE',
    });

    let activeSignal = existingOpen;
    const capAllowed = DAILY_SIGNAL_CAP <= 0 || engineState.signalsToday < DAILY_SIGNAL_CAP;
    if (
      evaluation.newSignal &&
      capAllowed &&
      engineState.lossesToday < DAILY_LOSS_LIMIT
    ) {
      const candidate = evaluation.newSignal;
      // Only deduplicate the exact same FVG setup or identical price within 10 minutes — never block subsequent same-direction signals
      const exactSameSetup = engineState.signals.some((s) => {
        if (s.pair !== pair || s.direction !== candidate.direction) return false;
        if (candidate.fvg?.id && s.fvg?.id === candidate.fvg.id) return true;
        const entryDiffPips = Math.abs(priceToPips(pair, s.entryPrice - candidate.entryPrice));
        return nowMs - s.createdAt < 10 * 60 * 1000 && entryDiffPips < 3;
      });
      if (!exactSameSetup) {
        engineState.signals.unshift(candidate);
        engineState.signalsToday += 1;
        activeSignal = candidate;
        signalsDirty = true;
      }
    }

    engineState.pairStates[pair] = {
      pair,
      quote,
      bias: evaluation.bias,
      classification: evaluation.classification,
      filters: evaluation.filters,
      activeSignal,
      candles: {
        M5: candles.M5.slice(-160),
        M15: candles.M15.slice(-160),
        H1: candles.H1.slice(-160),
        H4: candles.H4.slice(-140),
      },
      ema50H4: evaluation.ema50H4,
      ema200H4: evaluation.ema200H4,
      lastEvaluatedAt: nowMs,
    };
  }

  if (signalsDirty) {
    engineState.signals = engineState.signals.slice(0, 120);
    persistSignalsToDisk();
  }

  engineState.lastTickAt = nowMs;
  const snapshot = getDashboardSnapshot();

  for (const listener of listeners) {
    try {
      listener(snapshot);
    } catch {
      // Ignore closed stream listener
    }
  }

  return snapshot;
}

export function getDashboardSnapshot(): DashboardSnapshot {
  const nowMs = Date.now();
  const pairs = {} as Record<PairSymbol, PairEngineState>;
  for (const pair of PAIRS) {
    if (engineState.pairStates[pair]) {
      pairs[pair] = engineState.pairStates[pair]!;
    } else {
      const candles = getAllCandlesForPair(pair);
      const quote = getLatestQuote(pair) ?? {
        pair,
        bid: 0,
        ask: 0,
        mid: 0,
        spreadPips: 1.0,
        source: 'CACHE',
        timestamp: nowMs,
      };
      const evalOut = evaluatePairStrategy({
        pair,
        currentPrice: quote.mid || 1,
        spreadPips: quote.spreadPips,
        nowMs,
        candles,
        newsEvents: getCachedNewsCalendar(),
        dailySignalsUsed: engineState.signalsToday,
        dailyLosses: engineState.lossesToday,
        existingActiveSignal: null,
      });
      pairs[pair] = {
        pair,
        quote,
        bias: evalOut.bias,
        classification: evalOut.classification,
        filters: evalOut.filters,
        activeSignal: null,
        candles: {
          M5: candles.M5.slice(-160),
          M15: candles.M15.slice(-160),
          H1: candles.H1.slice(-160),
          H4: candles.H4.slice(-140),
        },
        ema50H4: evalOut.ema50H4,
        ema200H4: evalOut.ema200H4,
        lastEvaluatedAt: nowMs,
      };
    }
  }

  return {
    pairs,
    signals: engineState.signals,
    newsCalendar: getCachedNewsCalendar(),
    dailyStats: {
      dateUtc: engineState.dateUtc,
      signalsToday: engineState.signalsToday,
      dailyCap: DAILY_SIGNAL_CAP > 0 ? DAILY_SIGNAL_CAP : null,
      lossesToday: engineState.lossesToday,
      maxLosses: DAILY_LOSS_LIMIT,
      halted: engineState.lossesToday >= DAILY_LOSS_LIMIT,
    },
    feedHealth: {
      ...getFeedHealth(),
      lastTickAt: engineState.lastTickAt || nowMs,
    },
    serverTime: nowMs,
  };
}

export function signalsToCsv(signals: TradeSignal[]): string {
  const headers = [
    'ID',
    'Pair',
    'Direction',
    'Classification',
    'Status',
    'Session',
    'EntryPrice',
    'StopLoss',
    'ActiveStopLoss',
    'TP1',
    'TP2',
    'RiskPips',
    'SpreadPips',
    'PnLPips',
    'RMultiple',
    'CreatedAtUTC',
    'ClosedAtUTC',
    'Rationale',
  ];
  const rows = signals.map((s) =>
    [
      s.id,
      s.pair,
      s.direction,
      s.classification,
      s.status,
      s.session,
      s.entryPrice,
      s.stopLoss,
      s.activeStopLoss,
      s.takeProfit1,
      s.takeProfit2,
      s.riskPips,
      s.spreadPips,
      s.pnlPips,
      s.rMultiple,
      new Date(s.createdAt).toISOString(),
      s.closedAt ? new Date(s.closedAt).toISOString() : '',
      `"${(s.rationale || '').replace(/"/g, '""')}"`,
    ].join(',')
  );
  return [headers.join(','), ...rows].join('\n');
}
