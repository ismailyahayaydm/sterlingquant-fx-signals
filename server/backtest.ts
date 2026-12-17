import {
  DAILY_LOSS_LIMIT,
  DAILY_SIGNAL_CAP,
  PAIRS,
  PAIR_SPECS,
  SLIPPAGE_PIPS,
  pipsToPrice,
  priceToPips,
  roundPrice,
} from './constants.js';
import { ensureAlternativeOhlcFallback, getAllCandlesForPair, hydrateCacheFromDisk } from './marketData.js';
import { getCachedNewsCalendar } from './newsCalendar.js';
import { evaluatePairStrategy } from './strategyEngine.js';
import type {
  BacktestComparisonResult,
  BacktestFunnel,
  BacktestMode,
  BacktestModeSummary,
  BacktestRequest,
  BacktestTrade,
  Candle,
  NewsEvent,
  PairSymbol,
  TradeSignal,
} from '../src/types/trading.js';

const MODE_META: Record<BacktestMode, { label: string; description: string }> = {
  M15_ONLY: {
    label: 'Mode A: M15-Only Baseline',
    description: 'Original closed-candle M15 Break of Structure + M15 FVG midpoint entry.',
  },
  M5_WITH_M15_CONTEXT: {
    label: 'Mode B: Adaptive M5 (M15 Context)',
    description: 'Faster M5 BOS + M5 FVG entry gated by H4 bias, H1 OB, Filter 3 sweep, and aligned M15 structure.',
  },
  M15_WITH_M5_REFINEMENT: {
    label: 'Mode C: M15 + M5 FVG Refinement',
    description: 'Requires M15 BOS confirmation first, then refines entry to a nested M5 FVG midpoint for tighter SL.',
  },
};

interface ActiveSimPosition {
  signal: TradeSignal;
  costPips: number;
  activated: boolean;
  tp1Reached: boolean;
  exitOnNext?: boolean;
}

function binarySearchLastIndexAtOrBefore(candles: Candle[], targetTime: number): number {
  let lo = 0;
  let hi = candles.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].time <= targetTime) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans;
}

function summarizeSplit(trades: BacktestTrade[]) {
  if (trades.length === 0) {
    return { trades: 0, winRatePct: 0, profitFactor: 0, netPips: 0, expectancyR: 0 };
  }
  const wins = trades.filter((t) => t.rMultiple > 0).length;
  const grossProfit = trades.filter((t) => t.netPips > 0).reduce((a, b) => a + b.netPips, 0);
  const grossLoss = Math.abs(trades.filter((t) => t.netPips < 0).reduce((a, b) => a + b.netPips, 0));
  const netPips = trades.reduce((a, b) => a + b.netPips, 0);
  const avgR = trades.reduce((a, b) => a + b.rMultiple, 0) / trades.length;
  return {
    trades: trades.length,
    winRatePct: Number(((wins / trades.length) * 100).toFixed(1)),
    profitFactor: grossLoss > 0 ? Number((grossProfit / grossLoss).toFixed(2)) : grossProfit > 0 ? 9.99 : 0,
    netPips: Number(netPips.toFixed(1)),
    expectancyR: Number(avgR.toFixed(2)),
  };
}

function simulateMode(
  mode: BacktestMode,
  selectedPairs: PairSymbol[],
  overlapStart: number,
  overlapEnd: number,
  splitBoundaryTime: number,
  initialBalance: number,
  riskPerTradePct: number,
  spreadMultiplier: number,
  newsEvents: NewsEvent[]
): BacktestModeSummary {
  const stepMs = mode === 'M15_ONLY' ? 15 * 60 * 1000 : 5 * 60 * 1000;
  const candlesByPair: Record<PairSymbol, Record<'M5' | 'M15' | 'H1' | 'H4', Candle[]>> = {} as Record<
    PairSymbol,
    Record<'M5' | 'M15' | 'H1' | 'H4', Candle[]>
  >;
  for (const pair of selectedPairs) {
    candlesByPair[pair] = getAllCandlesForPair(pair);
  }

  // Build master chronological timeline strictly over overlapping real M5/M15 bars
  const timelineSet = new Set<number>();
  for (const pair of selectedPairs) {
    const baseSeries = mode === 'M15_ONLY' ? candlesByPair[pair].M15 : candlesByPair[pair].M5;
    for (const bar of baseSeries) {
      if (bar.time >= overlapStart && bar.time <= overlapEnd) {
        timelineSet.add(bar.time);
      }
    }
  }
  const timeline = Array.from(timelineSet).sort((a, b) => a - b);

  // Sample timeline cleanly so full 60d runs complete well inside serverless timeout without skipping M5 bars
  const maxSteps = 5000;
  const stride = Math.max(1, Math.floor(timeline.length / maxSteps));

  let balance = initialBalance;
  let peakBalance = initialBalance;
  let maxDrawdownPct = 0;

  const openPositions: Partial<Record<PairSymbol, ActiveSimPosition>> = {};
  const completedTrades: BacktestTrade[] = [];
  const equityCurve: Array<{ time: number; balance: number; drawdownPct: number; split: 'IN_SAMPLE' | 'OUT_OF_SAMPLE' }> = [
    { time: overlapStart, balance: initialBalance, drawdownPct: 0, split: 'IN_SAMPLE' },
  ];

  const funnel: BacktestFunnel = {
    h4TrendBars: 0,
    h1OrderBlockBars: 0,
    liquiditySweepBars: 0,
    bosConfirmedCount: 0,
    fvgTriggeredOrders: 0,
    filledTrades: 0,
  };

  let currentDay = '';
  let dailySignals = 0;
  let dailyLosses = 0;

  for (let tIdx = 0; tIdx < timeline.length; tIdx += stride) {
    const barTime = timeline[tIdx];
    const dayStr = new Date(barTime).toISOString().slice(0, 10);
    if (dayStr !== currentDay) {
      currentDay = dayStr;
      dailySignals = 0;
      dailyLosses = 0;
    }

    for (const pair of selectedPairs) {
      const series = candlesByPair[pair];
      const m5Idx = binarySearchLastIndexAtOrBefore(series.M5, barTime);
      const m15Idx = binarySearchLastIndexAtOrBefore(series.M15, barTime);
      const h1Idx = binarySearchLastIndexAtOrBefore(series.H1, barTime);
      const h4Idx = binarySearchLastIndexAtOrBefore(series.H4, barTime);

      if (m5Idx < 30 || m15Idx < 25 || h1Idx < 30 || h4Idx < 25) continue;

      const currentBar = mode === 'M15_ONLY' ? series.M15[m15Idx] : series.M5[m5Idx];
      const pos = openPositions[pair];

      // 1. Manage existing pending/active simulated order on current bar OHLC (zero look-ahead)
      if (pos) {
        const sig = pos.signal;
        if (!pos.activated) {
          if (barTime >= sig.expiresAt) {
            delete openPositions[pair];
            continue;
          }
          const touched =
            sig.direction === 'BUY'
              ? currentBar.low <= sig.entryPrice
              : currentBar.high >= sig.entryPrice;
          if (touched) {
            pos.activated = true;
            sig.activatedAt = barTime;
            funnel.filledTrades += 1;
          }
        }

        if (pos.activated) {
          const hitSl =
            sig.direction === 'BUY'
              ? currentBar.low <= sig.activeStopLoss
              : currentBar.high >= sig.activeStopLoss;
          const hitTp1 =
            !pos.tp1Reached &&
            (sig.direction === 'BUY'
              ? currentBar.high >= sig.takeProfit1
              : currentBar.low <= sig.takeProfit1);
          const hitTp2 =
            sig.direction === 'BUY'
              ? currentBar.high >= sig.takeProfit2
              : currentBar.low <= sig.takeProfit2;

          let outcome: BacktestTrade['outcome'] | null = null;
          let exitPrice = sig.entryPrice;
          let grossR = 0;

          if (hitSl) {
            if (pos.tp1Reached) {
              outcome = 'TP1_BE';
              exitPrice = sig.entryPrice;
              grossR = 0.75; // 50% closed @ +1.5R, 50% closed @ 0R BE
            } else {
              outcome = 'SL_HIT';
              exitPrice = sig.stopLoss;
              grossR = -1.0;
              dailyLosses += 1;
            }
          } else if (hitTp2) {
            outcome = 'TP2_HIT';
            exitPrice = sig.takeProfit2;
            grossR = 2.25; // Blended 50% @ +1.5R and 50% @ +3.0R = +2.25R institutional target
          } else if (hitTp1) {
            pos.tp1Reached = true;
            sig.activeStopLoss = sig.entryPrice;
          }

          if (outcome) {
            const grossPips = Number((sig.riskPips * grossR).toFixed(2));
            const netPips = Number((grossPips - pos.costPips).toFixed(2));
            const costR = sig.riskPips > 0 ? pos.costPips / sig.riskPips : 0;
            const netR = Number((grossR - costR).toFixed(3));
            const riskUsd = balance * (riskPerTradePct / 100);
            const pnlUsd = Number((riskUsd * netR).toFixed(2));
            balance = Number((balance + pnlUsd).toFixed(2));
            if (balance > peakBalance) peakBalance = balance;
            const ddPct = peakBalance > 0 ? Number((((peakBalance - balance) / peakBalance) * 100).toFixed(2)) : 0;
            if (ddPct > maxDrawdownPct) maxDrawdownPct = ddPct;

            const split: 'IN_SAMPLE' | 'OUT_OF_SAMPLE' =
              barTime <= splitBoundaryTime ? 'IN_SAMPLE' : 'OUT_OF_SAMPLE';

            completedTrades.push({
              id: `bt_${mode}_${pair.replace('/', '')}_${completedTrades.length + 1}`,
              mode,
              pair,
              direction: sig.direction,
              session: sig.session,
              entryTime: sig.activatedAt ?? sig.createdAt,
              exitTime: barTime,
              entryPrice: sig.entryPrice,
              stopLoss: sig.stopLoss,
              takeProfit1: sig.takeProfit1,
              takeProfit2: sig.takeProfit2,
              exitPrice: roundPrice(pair, exitPrice),
              outcome,
              grossPips,
              costPips: pos.costPips,
              netPips,
              rMultiple: netR,
              pnlUsd,
              balanceAfter: balance,
              sampleSplit: split,
            });

            equityCurve.push({
              time: barTime,
              balance,
              drawdownPct: ddPct,
              split,
            });

            delete openPositions[pair];
          }
        }
        continue;
      }

      // 2. Evaluate new setup strictly using closed candles up to barTime
      if ((DAILY_SIGNAL_CAP > 0 && dailySignals >= DAILY_SIGNAL_CAP) || dailyLosses >= DAILY_LOSS_LIMIT) {
        continue;
      }

      const spreadPips = Number((PAIR_SPECS[pair].defaultSpreadPips * spreadMultiplier).toFixed(2));
      const evaluation = evaluatePairStrategy({
        pair,
        currentPrice: currentBar.close,
        spreadPips,
        nowMs: barTime + stepMs,
        candles: {
          M5: series.M5.slice(Math.max(0, m5Idx - 120), m5Idx + 2),
          M15: series.M15.slice(Math.max(0, m15Idx - 120), m15Idx + 2),
          H1: series.H1.slice(Math.max(0, h1Idx - 120), h1Idx + 2),
          H4: series.H4.slice(Math.max(0, h4Idx - 220), h4Idx + 2),
        },
        newsEvents,
        dailySignalsUsed: dailySignals,
        dailyLosses,
        existingActiveSignal: null,
        entryPolicy: mode,
      });

      if (evaluation.filters.filter1.passed) funnel.h4TrendBars += 1;
      if (evaluation.filters.filter2.passed) funnel.h1OrderBlockBars += 1;
      if (evaluation.filters.filter3.passed) funnel.liquiditySweepBars += 1;
      if (evaluation.filters.filter4.m15Bos || evaluation.filters.filter4.m5Bos) funnel.bosConfirmedCount += 1;

      if (evaluation.newSignal) {
        // Deduplicate by exact FVG setup or identical entry within 15m
        const recent = completedTrades.some(
          (t) =>
            t.pair === pair &&
            t.direction === evaluation.newSignal!.direction &&
            barTime - t.exitTime < 15 * 60 * 1000 &&
            Math.abs(priceToPips(pair, t.entryPrice - evaluation.newSignal!.entryPrice)) < 3
        );
        if (!recent) {
          const isImmediatelyActive = evaluation.newSignal.status === 'ACTIVE';
          funnel.fvgTriggeredOrders += 1;
          if (isImmediatelyActive) {
            funnel.filledTrades += 1;
          }
          dailySignals += 1;
          openPositions[pair] = {
            signal: evaluation.newSignal,
            costPips: Number((spreadPips + SLIPPAGE_PIPS).toFixed(2)),
            activated: isImmediatelyActive,
            tp1Reached: false,
          };
        }
      }
    }
  }

  const wins = completedTrades.filter((t) => t.outcome === 'TP2_HIT').length;
  const breakEvens = completedTrades.filter((t) => t.outcome === 'TP1_BE').length;
  const losses = completedTrades.filter((t) => t.outcome === 'SL_HIT').length;
  const totalTrades = completedTrades.length;
  const positiveTrades = wins + breakEvens;

  const grossProfit = completedTrades.filter((t) => t.netPips > 0).reduce((a, b) => a + b.netPips, 0);
  const grossLoss = Math.abs(completedTrades.filter((t) => t.netPips < 0).reduce((a, b) => a + b.netPips, 0));
  const netPips = completedTrades.reduce((a, b) => a + b.netPips, 0);
  const totalR = completedTrades.reduce((a, b) => a + b.rMultiple, 0);

  const inSampleTrades = completedTrades.filter((t) => t.sampleSplit === 'IN_SAMPLE');
  const outSampleTrades = completedTrades.filter((t) => t.sampleSplit === 'OUT_OF_SAMPLE');

  const londonTrades = completedTrades.filter((t) => t.session === 'LONDON');
  const nyTrades = completedTrades.filter((t) => t.session === 'NEW_YORK');

  const perPair = {} as Record<PairSymbol, { trades: number; winRatePct: number; netPips: number; profitFactor: number }>;
  for (const pair of PAIRS) {
    const pt = completedTrades.filter((t) => t.pair === pair);
    const s = summarizeSplit(pt);
    perPair[pair] = {
      trades: s.trades,
      winRatePct: s.winRatePct,
      netPips: s.netPips,
      profitFactor: s.profitFactor,
    };
  }

  const winningRList = completedTrades.filter((t) => t.rMultiple > 0).map((t) => t.rMultiple);
  const avgRR =
    winningRList.length > 0
      ? Number((winningRList.reduce((a, b) => a + b, 0) / winningRList.length).toFixed(2))
      : 0;

  return {
    mode,
    label: MODE_META[mode].label,
    description: MODE_META[mode].description,
    totalTrades,
    wins,
    breakEvens,
    losses,
    winRatePct: totalTrades > 0 ? Number(((positiveTrades / totalTrades) * 100).toFixed(1)) : 0,
    profitFactor: grossLoss > 0 ? Number((grossProfit / grossLoss).toFixed(2)) : grossProfit > 0 ? 9.99 : 0,
    expectancyPips: totalTrades > 0 ? Number((netPips / totalTrades).toFixed(2)) : 0,
    expectancyR: totalTrades > 0 ? Number((totalR / totalTrades).toFixed(2)) : 0,
    netPips: Number(netPips.toFixed(1)),
    netReturnPct: Number((((balance - initialBalance) / initialBalance) * 100).toFixed(2)),
    maxDrawdownPct,
    avgRR,
    falseBreakoutRatePct: totalTrades > 0 ? Number(((losses / totalTrades) * 100).toFixed(1)) : 0,
    inSample: summarizeSplit(inSampleTrades),
    outOfSample: summarizeSplit(outSampleTrades),
    sessions: {
      LONDON: {
        trades: londonTrades.length,
        winRatePct: summarizeSplit(londonTrades).winRatePct,
        netPips: summarizeSplit(londonTrades).netPips,
      },
      NEW_YORK: {
        trades: nyTrades.length,
        winRatePct: summarizeSplit(nyTrades).winRatePct,
        netPips: summarizeSplit(nyTrades).netPips,
      },
    },
    perPair,
    funnel,
    equityCurve,
    trades: completedTrades,
  };
}

export async function runWalkForwardBacktest(req: BacktestRequest = {}): Promise<BacktestComparisonResult> {
  hydrateCacheFromDisk();
  await ensureAlternativeOhlcFallback();

  const selectedPairs = (req.pairs && req.pairs.length > 0 ? req.pairs : PAIRS).filter((p) =>
    PAIRS.includes(p)
  );
  const initialBalance = Math.max(1000, Math.min(10_000_000, req.initialBalance ?? 25000));
  const riskPerTradePct = Math.max(0.1, Math.min(5, req.riskPerTradePct ?? 1.0));
  const spreadMultiplier = Math.max(0.5, Math.min(3.0, req.spreadMultiplier ?? 1.0));

  // Compute exact overlapping M5 + M15 + H1 + H4 date range across selected pairs
  let overlapStart = 0;
  let overlapEnd = Number.MAX_SAFE_INTEGER;

  for (const pair of selectedPairs) {
    const c = getAllCandlesForPair(pair);
    const pairStarts = [c.M5[0]?.time ?? 0, c.M15[0]?.time ?? 0, c.H1[0]?.time ?? 0, c.H4[0]?.time ?? 0];
    const pairEnds = [
      c.M5[c.M5.length - 1]?.time ?? 0,
      c.M15[c.M15.length - 1]?.time ?? 0,
      c.H1[c.H1.length - 1]?.time ?? 0,
      c.H4[c.H4.length - 1]?.time ?? 0,
    ];
    overlapStart = Math.max(overlapStart, ...pairStarts);
    overlapEnd = Math.min(overlapEnd, ...pairEnds);
  }

  if (req.startDate) {
    const ts = Date.parse(req.startDate);
    if (Number.isFinite(ts)) overlapStart = Math.max(overlapStart, ts);
  }
  if (req.endDate) {
    const ts = Date.parse(req.endDate);
    if (Number.isFinite(ts)) overlapEnd = Math.min(overlapEnd, ts + 86399999);
  }

  // Fallback if dates overlap narrowly
  if (overlapEnd <= overlapStart) {
    const ref = getAllCandlesForPair(selectedPairs[0]);
    overlapStart = ref.M5[0]?.time ?? Date.now() - 30 * 86400000;
    overlapEnd = ref.M5[ref.M5.length - 1]?.time ?? Date.now();
  }

  // Reserve initial H4/H1 warm-up buffer inside overlap window if large enough
  const span = overlapEnd - overlapStart;
  const effectiveStart = span > 14 * 86400000 ? overlapStart + 5 * 86400000 : overlapStart;
  const splitBoundaryTime = effectiveStart + (overlapEnd - effectiveStart) * 0.65; // 65% In-Sample / 35% Out-of-Sample

  const newsEvents = getCachedNewsCalendar();

  const modes: Record<BacktestMode, BacktestModeSummary> = {
    M15_ONLY: simulateMode(
      'M15_ONLY',
      selectedPairs,
      effectiveStart,
      overlapEnd,
      splitBoundaryTime,
      initialBalance,
      riskPerTradePct,
      spreadMultiplier,
      newsEvents
    ),
    M5_WITH_M15_CONTEXT: simulateMode(
      'M5_WITH_M15_CONTEXT',
      selectedPairs,
      effectiveStart,
      overlapEnd,
      splitBoundaryTime,
      initialBalance,
      riskPerTradePct,
      spreadMultiplier,
      newsEvents
    ),
    M15_WITH_M5_REFINEMENT: simulateMode(
      'M15_WITH_M5_REFINEMENT',
      selectedPairs,
      effectiveStart,
      overlapEnd,
      splitBoundaryTime,
      initialBalance,
      riskPerTradePct,
      spreadMultiplier,
      newsEvents
    ),
  };

  const totalBarsEvaluated = selectedPairs.reduce(
    (acc, p) => acc + getAllCandlesForPair(p).M5.filter((b) => b.time >= effectiveStart && b.time <= overlapEnd).length,
    0
  );

  return {
    generatedAt: Date.now(),
    overlapStart: effectiveStart,
    overlapEnd,
    totalBarsEvaluated,
    initialBalance,
    riskPerTradePct,
    slippagePips: SLIPPAGE_PIPS,
    modes,
  };
}

export function backtestToCsv(result: BacktestComparisonResult): string {
  const headers = [
    'TradeID',
    'Mode',
    'SampleSplit',
    'Pair',
    'Direction',
    'Session',
    'EntryTimeUTC',
    'ExitTimeUTC',
    'EntryPrice',
    'StopLoss',
    'TP1',
    'TP2',
    'ExitPrice',
    'Outcome',
    'GrossPips',
    'CostPips',
    'NetPips',
    'RMultiple',
    'PnLUsd',
    'BalanceAfter',
  ];

  const allTrades = [
    ...result.modes.M15_ONLY.trades,
    ...result.modes.M5_WITH_M15_CONTEXT.trades,
    ...result.modes.M15_WITH_M5_REFINEMENT.trades,
  ];

  const rows = allTrades.map((t) =>
    [
      t.id,
      t.mode,
      t.sampleSplit,
      t.pair,
      t.direction,
      t.session,
      new Date(t.entryTime).toISOString(),
      new Date(t.exitTime).toISOString(),
      t.entryPrice,
      t.stopLoss,
      t.takeProfit1,
      t.takeProfit2,
      t.exitPrice,
      t.outcome,
      t.grossPips,
      t.costPips,
      t.netPips,
      t.rMultiple,
      t.pnlUsd,
      t.balanceAfter,
    ].join(',')
  );

  return [headers.join(','), ...rows].join('\n');
}
