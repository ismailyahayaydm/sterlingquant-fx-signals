import {
  DAILY_LOSS_LIMIT,
  DAILY_SIGNAL_CAP,
  PAIR_SPECS,
  PENDING_EXPIRATION_MS,
  pipsToPrice,
  priceToPips,
  roundPrice,
} from './constants.js';
import { checkNewsGuard, getTradingSession } from './newsCalendar.js';
import type {
  BiasDirection,
  Candle,
  Direction,
  EntryClassification,
  FairValueGap,
  FilterBreakdown,
  LiquiditySweep,
  NewsEvent,
  OrderBlockZone,
  PairSymbol,
  TradeSignal,
} from '../src/types/trading.js';

export function computeEMA(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const k = 2 / (period + 1);
  const out: number[] = new Array(values.length);
  let ema = values[0];
  out[0] = ema;
  for (let i = 1; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
    out[i] = ema;
  }
  return out;
}

export function computeATR(candles: Candle[], period = 14): number {
  if (candles.length < 2) return 0;
  const trs: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i];
    const prevClose = candles[i - 1].close;
    const tr = Math.max(
      c.high - c.low,
      Math.abs(c.high - prevClose),
      Math.abs(c.low - prevClose)
    );
    trs.push(tr);
  }
  const slice = trs.slice(-period);
  const sum = slice.reduce((acc, v) => acc + v, 0);
  return slice.length > 0 ? sum / slice.length : 0;
}

export function evaluateFilter1H4Bias(h4Closed: Candle[]): {
  passed: boolean;
  bias: BiasDirection;
  price: number;
  ema50: number;
  ema200: number;
  ema50Series: number[];
  ema200Series: number[];
  detail: string;
} {
  if (h4Closed.length < 20) {
    return {
      passed: false,
      bias: 'NEUTRAL',
      price: h4Closed[h4Closed.length - 1]?.close ?? 0,
      ema50: 0,
      ema200: 0,
      ema50Series: [],
      ema200Series: [],
      detail: 'Insufficient H4 history for EMA 50/200',
    };
  }
  const closes = h4Closed.map((c) => c.close);
  const ema50Series = computeEMA(closes, 50);
  const ema200Series = computeEMA(closes, 200);
  const lastPrice = closes[closes.length - 1];
  const ema50 = ema50Series[ema50Series.length - 1];
  const ema200 = ema200Series[ema200Series.length - 1];

  let bias: BiasDirection = 'NEUTRAL';
  if (lastPrice > ema50 && lastPrice > ema200) {
    bias = 'BUY';
  } else if (lastPrice < ema50 && lastPrice < ema200) {
    bias = 'SELL';
  }

  return {
    passed: bias !== 'NEUTRAL',
    bias,
    price: lastPrice,
    ema50,
    ema200,
    ema50Series,
    ema200Series,
    detail:
      bias === 'BUY'
        ? 'H4 price aligned above EMA 50 & EMA 200'
        : bias === 'SELL'
        ? 'H4 price aligned below EMA 50 & EMA 200'
        : 'H4 price between EMA 50 and EMA 200 (Neutral)',
  };
}

// Filter 2: Scan 100-bar H1 lookback for unmitigated institutional Order Blocks (> 1.5x H1 ATR)
export function findH1FreshZones(
  pair: PairSymbol,
  h1Closed: Candle[],
  bias: BiasDirection
): { zones: OrderBlockZone[]; activeZone: OrderBlockZone | null } {
  if (bias === 'NEUTRAL' || h1Closed.length < 25) {
    return { zones: [], activeZone: null };
  }

  const lookback = h1Closed.slice(-100);
  const h1Atr = computeATR(lookback, 14);
  if (h1Atr <= 0) return { zones: [], activeZone: null };

  const zones: OrderBlockZone[] = [];

  for (let i = 2; i < lookback.length - 3; i++) {
    const ob = lookback[i];
    const next1 = lookback[i + 1];
    const next2 = lookback[i + 2];

    if (bias === 'BUY' && ob.close < ob.open) {
      const impulseHigh = Math.max(next1.high, next2.high);
      const impulseMove = impulseHigh - ob.low;
      const ratio = impulseMove / h1Atr;
      if (ratio > 1.5 && next1.close > ob.high) {
        let touches = 0;
        let mitigated = false;
        let inTouch = false;
        for (let j = i + 3; j < lookback.length; j++) {
          const bar = lookback[j];
          if (bar.close < ob.low) {
            mitigated = true;
            break;
          }
          const overlaps = bar.low <= ob.high && bar.high >= ob.low;
          if (overlaps && !inTouch) {
            touches += 1;
            inTouch = true;
          } else if (!overlaps) {
            inTouch = false;
          }
          if (touches > 2) {
            mitigated = true;
            break;
          }
        }
        if (!mitigated) {
          zones.push({
            id: `ob_${pair}_BUY_${ob.time}`,
            direction: 'BUY',
            high: roundPrice(pair, ob.high),
            low: roundPrice(pair, ob.low),
            impulseAtrRatio: Number(ratio.toFixed(2)),
            formedAt: ob.time,
            touches,
            mitigated: false,
          });
        }
      }
    }

    if (bias === 'SELL' && ob.close > ob.open) {
      const impulseLow = Math.min(next1.low, next2.low);
      const impulseMove = ob.high - impulseLow;
      const ratio = impulseMove / h1Atr;
      if (ratio > 1.5 && next1.close < ob.low) {
        let touches = 0;
        let mitigated = false;
        let inTouch = false;
        for (let j = i + 3; j < lookback.length; j++) {
          const bar = lookback[j];
          if (bar.close > ob.high) {
            mitigated = true;
            break;
          }
          const overlaps = bar.high >= ob.low && bar.low <= ob.high;
          if (overlaps && !inTouch) {
            touches += 1;
            inTouch = true;
          } else if (!overlaps) {
            inTouch = false;
          }
          if (touches > 2) {
            mitigated = true;
            break;
          }
        }
        if (!mitigated) {
          zones.push({
            id: `ob_${pair}_SELL_${ob.time}`,
            direction: 'SELL',
            high: roundPrice(pair, ob.high),
            low: roundPrice(pair, ob.low),
            impulseAtrRatio: Number(ratio.toFixed(2)),
            formedAt: ob.time,
            touches,
            mitigated: false,
          });
        }
      }
    }
  }

  zones.sort((a, b) => b.formedAt - a.formedAt);
  const currentPrice = lookback[lookback.length - 1].close;
  // Prefer zone closest to current price or most recently formed fresh zone
  let activeZone = zones[0] ?? null;
  if (zones.length > 1) {
    const insideOrNear = zones.find((z) => {
      const pad = h1Atr * 1.5;
      return currentPrice >= z.low - pad && currentPrice <= z.high + pad;
    });
    if (insideOrNear) activeZone = insideOrNear;
  }

  return { zones, activeZone };
}

function findFractalSwings(
  candles: Candle[],
  direction: Direction,
  wing = 2
): Array<{ idx: number; price: number; time: number }> {
  const swings: Array<{ idx: number; price: number; time: number }> = [];
  for (let i = wing; i < candles.length - wing; i++) {
    if (direction === 'BUY') {
      const l = candles[i].low;
      let isPivot = true;
      for (let w = 1; w <= wing; w++) {
        if (!(l < candles[i - w].low && l <= candles[i + w].low)) {
          isPivot = false;
          break;
        }
      }
      if (isPivot) {
        swings.push({ idx: i, price: l, time: candles[i].time });
      }
    } else {
      const h = candles[i].high;
      let isPivot = true;
      for (let w = 1; w <= wing; w++) {
        if (!(h > candles[i - w].high && h >= candles[i + w].high)) {
          isPivot = false;
          break;
        }
      }
      if (isPivot) {
        swings.push({ idx: i, price: h, time: candles[i].time });
      }
    }
  }
  return swings;
}

// Filter 3: Liquidity Sweep & Wick (Newest-First across fresh H1 zones + intraday continuation sweeps)
export function detectLiquiditySweep(
  pair: PairSymbol,
  bias: BiasDirection,
  zones: OrderBlockZone[],
  m15Closed: Candle[],
  m5Closed: Candle[]
): LiquiditySweep | null {
  if (bias === 'NEUTRAL' || zones.length === 0) return null;
  const dir: Direction = bias;

  const isNearAnyOb = (priceLow: number, priceHigh: number): boolean => {
    for (const z of zones) {
      const span = Math.max(z.high - z.low, pipsToPrice(pair, 10));
      const lo = z.low - span * 0.75;
      const hi = z.high + span * 0.75;
      if (dir === 'BUY' && priceLow <= hi && priceLow >= lo - span) return true;
      if (dir === 'SELL' && priceHigh >= lo && priceHigh <= hi + span) return true;
    }
    return false;
  };

  const scanBarsForSweep = (
    bars: Candle[],
    isM5Fallback: boolean,
    requireObProximity: boolean
  ): LiquiditySweep | null => {
    const windowBars = bars.slice(-96);
    if (windowBars.length < 10) return null;
    const swings = findFractalSwings(windowBars, dir, isM5Fallback ? 1 : 2);
    if (swings.length === 0) return null;

    const minZoneTime = Math.min(...zones.map((z) => z.formedAt));

    // Scan newest-first
    for (let i = windowBars.length - 1; i >= 4; i--) {
      const bar = windowBars[i];
      if (requireObProximity && bar.time < minZoneTime) break;
      if (requireObProximity && !isNearAnyOb(bar.low, bar.high)) continue;

      // Check ALL prior swings (never break after checking only the first!)
      for (let s = swings.length - 1; s >= 0; s--) {
        const sw = swings[s];
        if (sw.idx >= i - 1) continue;
        if (dir === 'BUY') {
          if (bar.low < sw.price && bar.close > sw.price) {
            return {
              direction: 'BUY',
              method: isM5Fallback ? 'M5_FRACTAL_FALLBACK' : 'METHOD_A_WICK',
              sweptLevel: roundPrice(pair, sw.price),
              wickExtreme: roundPrice(pair, bar.low),
              timestamp: bar.time,
            };
          }
          if (i + 1 < windowBars.length) {
            const nextBar = windowBars[i + 1];
            if (bar.close <= sw.price && nextBar.close > sw.price) {
              return {
                direction: 'BUY',
                method: isM5Fallback ? 'M5_FRACTAL_FALLBACK' : 'METHOD_B_RECLAIM',
                sweptLevel: roundPrice(pair, sw.price),
                wickExtreme: roundPrice(pair, Math.min(bar.low, nextBar.low)),
                timestamp: nextBar.time,
              };
            }
          }
        } else {
          if (bar.high > sw.price && bar.close < sw.price) {
            return {
              direction: 'SELL',
              method: isM5Fallback ? 'M5_FRACTAL_FALLBACK' : 'METHOD_A_WICK',
              sweptLevel: roundPrice(pair, sw.price),
              wickExtreme: roundPrice(pair, bar.high),
              timestamp: bar.time,
            };
          }
          if (i + 1 < windowBars.length) {
            const nextBar = windowBars[i + 1];
            if (bar.close >= sw.price && nextBar.close < sw.price) {
              return {
                direction: 'SELL',
                method: isM5Fallback ? 'M5_FRACTAL_FALLBACK' : 'METHOD_B_RECLAIM',
                sweptLevel: roundPrice(pair, sw.price),
                wickExtreme: roundPrice(pair, Math.max(bar.high, nextBar.high)),
                timestamp: nextBar.time,
              };
            }
          }
        }
      }
    }
    return null;
  };

  return (
    scanBarsForSweep(m15Closed, false, true) ??
    scanBarsForSweep(m5Closed, true, true) ??
    scanBarsForSweep(m15Closed, false, false) ??
    scanBarsForSweep(m5Closed, true, false)
  );
}

function detectBosAndFvg(
  pair: PairSymbol,
  barsClosed: Candle[],
  timeframe: 'M5' | 'M15',
  direction: Direction,
  sinceTimestamp: number,
  spreadPips: number,
  atrMultiplierMinBos: number,
  atrMultiplierMinFvg: number
): {
  bosConfirmed: boolean;
  bosTime: number;
  structureExtreme: number;
  fvg: FairValueGap | null;
  rejectReason?: string;
} {
  if (barsClosed.length < 15) {
    return { bosConfirmed: false, bosTime: 0, structureExtreme: 0, fvg: null };
  }

  const recent = barsClosed.slice(-60);
  const atr = computeATR(recent, 14);
  const spreadPrice = pipsToPrice(pair, spreadPips);

  // Opposite-side pivots define the structural high/low to break (1-bar pivot catches intraday M5/M15 structure cleanly)
  const oppSwings = findFractalSwings(recent, direction === 'BUY' ? 'SELL' : 'BUY', 1);
  let bosIdx = -1;
  let bosTime = 0;

  for (let i = recent.length - 1; i >= 3; i--) {
    const bar = recent[i];
    if (bar.time < sinceTimestamp) break;
    const priorSwing = [...oppSwings].reverse().find((sw) => sw.idx < i);
    if (!priorSwing) continue;

    if (direction === 'BUY') {
      const displacement = bar.close - priorSwing.price;
      if (bar.close > priorSwing.price && displacement >= atr * atrMultiplierMinBos) {
        bosIdx = i;
        bosTime = bar.time;
        break;
      }
    } else {
      const displacement = priorSwing.price - bar.close;
      if (bar.close < priorSwing.price && displacement >= atr * atrMultiplierMinBos) {
        bosIdx = i;
        bosTime = bar.time;
        break;
      }
    }
  }

  if (bosIdx === -1) {
    return { bosConfirmed: false, bosTime: 0, structureExtreme: 0, fvg: null };
  }

  const legBars = recent.slice(Math.max(2, bosIdx - 6), recent.length);
  const structureExtreme =
    direction === 'BUY'
      ? Math.min(...legBars.map((b) => b.low))
      : Math.max(...legBars.map((b) => b.high));

  // Scan newest-first for clean unfilled FVG formed on the BOS displacement leg within intraday reach
  const minFvgSize = Math.max(spreadPrice * 1.1, atr * atrMultiplierMinFvg);
  const currentClose = recent[recent.length - 1].close;
  const maxReachDist = Math.max(atr * 4.0, pipsToPrice(pair, 40));
  for (let i = recent.length - 1; i >= Math.max(2, bosIdx - 3); i--) {
    const c1 = recent[i - 2];
    const c3 = recent[i];
    if (direction === 'BUY' && c3.low > c1.high) {
      const gapSize = c3.low - c1.high;
      if (gapSize < minFvgSize) continue;
      if (currentClose - c3.low > maxReachDist) continue;
      // Check if completely filled by subsequent closed bars
      let filled = false;
      for (let k = i + 1; k < recent.length; k++) {
        if (recent[k].close < c1.high) {
          filled = true;
          break;
        }
      }
      if (filled) continue;
      const midpoint = roundPrice(pair, (c3.low + c1.high) / 2);
      return {
        bosConfirmed: true,
        bosTime,
        structureExtreme,
        fvg: {
          id: `fvg_${pair}_${timeframe}_BUY_${c3.time}`,
          timeframe,
          direction: 'BUY',
          top: roundPrice(pair, c3.low),
          bottom: roundPrice(pair, c1.high),
          midpoint,
          formedAt: c3.time,
          sizePips: Number(priceToPips(pair, gapSize).toFixed(2)),
          filled: false,
        },
      };
    }

    if (direction === 'SELL' && c1.low > c3.high) {
      const gapSize = c1.low - c3.high;
      if (gapSize < minFvgSize) continue;
      if (c3.high - currentClose > maxReachDist) continue;
      let filled = false;
      for (let k = i + 1; k < recent.length; k++) {
        if (recent[k].close > c1.low) {
          filled = true;
          break;
        }
      }
      if (filled) continue;
      const midpoint = roundPrice(pair, (c1.low + c3.high) / 2);
      return {
        bosConfirmed: true,
        bosTime,
        structureExtreme,
        fvg: {
          id: `fvg_${pair}_${timeframe}_SELL_${c3.time}`,
          timeframe,
          direction: 'SELL',
          top: roundPrice(pair, c1.low),
          bottom: roundPrice(pair, c3.high),
          midpoint,
          formedAt: c3.time,
          sizePips: Number(priceToPips(pair, gapSize).toFixed(2)),
          filled: false,
        },
      };
    }
  }

  return {
    bosConfirmed: true,
    bosTime,
    structureExtreme,
    fvg: null,
    rejectReason: 'BOS confirmed; awaiting clean FVG meeting spread/ATR threshold',
  };
}

export interface EvaluatePairInput {
  pair: PairSymbol;
  currentPrice: number;
  bidPrice?: number;
  askPrice?: number;
  spreadPips: number;
  nowMs: number;
  candles: {
    M5: Candle[];
    M15: Candle[];
    H1: Candle[];
    H4: Candle[];
  };
  newsEvents: NewsEvent[];
  dailySignalsUsed: number;
  dailyLosses: number;
  existingActiveSignal: TradeSignal | null;
  entryPolicy?: 'LIVE_ADAPTIVE' | 'M15_ONLY' | 'M5_WITH_M15_CONTEXT' | 'M15_WITH_M5_REFINEMENT';
}

export interface EvaluatePairOutput {
  bias: BiasDirection;
  classification: EntryClassification;
  filters: FilterBreakdown;
  ema50H4: number[];
  ema200H4: number[];
  newSignal: TradeSignal | null;
}

export function evaluatePairStrategy(input: EvaluatePairInput): EvaluatePairOutput {
  const {
    pair,
    currentPrice,
    bidPrice,
    askPrice,
    spreadPips,
    nowMs,
    candles,
    newsEvents,
    dailySignalsUsed,
    dailyLosses,
    entryPolicy = 'LIVE_ADAPTIVE',
  } = input;
  const halfSpread = pipsToPrice(pair, spreadPips / 2);
  const liveAsk = askPrice ?? currentPrice + halfSpread;
  const liveBid = bidPrice ?? currentPrice - halfSpread;

  // Closed-candle slicing (exclude live forming bar at index -1)
  const h4Closed = candles.H4.length > 1 ? candles.H4.slice(0, -1) : candles.H4;
  const h1Closed = candles.H1.length > 1 ? candles.H1.slice(0, -1) : candles.H1;
  const m15Closed = candles.M15.length > 1 ? candles.M15.slice(0, -1) : candles.M15;
  const m5Closed = candles.M5.length > 1 ? candles.M5.slice(0, -1) : candles.M5;

  // Filter 1
  const f1 = evaluateFilter1H4Bias(h4Closed);

  // Filter 2
  const f2 = findH1FreshZones(pair, h1Closed, f1.bias);

  // Filter 3
  const sweep = f1.passed && f2.zones.length > 0 ? detectLiquiditySweep(pair, f1.bias, f2.zones, m15Closed, m5Closed) : null;

  // Filter 5 (evaluate timing, news, daily limits)
  const { session, inKillzone } = getTradingSession(nowMs);
  const news = checkNewsGuard(pair, nowMs, newsEvents);
  const halted = dailyLosses >= DAILY_LOSS_LIMIT;
  const capReached = DAILY_SIGNAL_CAP > 0 && dailySignalsUsed >= DAILY_SIGNAL_CAP;
  const f5Passed = inKillzone && !news.blocked && !halted && !capReached;

  let f5Detail = `${session.replace('_', ' ')} Killzone active · ${dailySignalsUsed} signals today (No Cap)`;
  if (!inKillzone) f5Detail = 'Outside London (06–12 GMT) / NY (12–22 GMT) Killzones';
  else if (news.blocked) f5Detail = `News Blackout: ${news.detail}`;
  else if (halted) f5Detail = `Daily Risk Guard (${dailyLosses}/${DAILY_LOSS_LIMIT} SL hits)`;
  else if (capReached) f5Detail = `Daily Signal Cap reached (${dailySignalsUsed}/${DAILY_SIGNAL_CAP})`;

  // Filter 4: Dual-Timeframe Confirmation
  let classification: EntryClassification = 'INVALID SETUP';
  let m15Bos = false;
  let m5Bos = false;
  let activeFvg: FairValueGap | null = null;
  let f4Detail = 'Awaiting H4 bias, H1 Order Block, and Liquidity Sweep';
  let newSignal: TradeSignal | null = null;

  if (f1.passed && f2.activeZone && sweep) {
    const dir = f1.bias as Direction;
    const m15Res = detectBosAndFvg(pair, m15Closed, 'M15', dir, sweep.timestamp, spreadPips, 0.15, 0.12);
    const m5Res = detectBosAndFvg(pair, m5Closed, 'M5', dir, sweep.timestamp, spreadPips, 0.18, 0.12);

    m15Bos = m15Res.bosConfirmed;
    m5Bos = m5Res.bosConfirmed;

    // Check M15 directional context conflict (reject M5 if M15 broke opposite way more recently)
    const oppDir: Direction = dir === 'BUY' ? 'SELL' : 'BUY';
    const oppM15 = detectBosAndFvg(pair, m15Closed, 'M15', oppDir, sweep.timestamp, spreadPips, 0.35, 0.2);
    const m15ContextAligned = !oppM15.bosConfirmed || oppM15.bosTime < m5Res.bosTime;

    let selectedMode: 'M15_CONFIRMED' | 'M5_CONFIRMED' | null = null;
    let selectedStructureExtreme = sweep.wickExtreme;

    if (entryPolicy === 'M15_ONLY') {
      if (m15Res.bosConfirmed && m15Res.fvg) {
        selectedMode = 'M15_CONFIRMED';
        activeFvg = m15Res.fvg;
        selectedStructureExtreme = m15Res.structureExtreme || sweep.wickExtreme;
      }
    } else if (entryPolicy === 'M15_WITH_M5_REFINEMENT') {
      if (m15Res.bosConfirmed && m5Res.fvg && m15ContextAligned) {
        selectedMode = 'M15_CONFIRMED';
        activeFvg = m5Res.fvg;
        selectedStructureExtreme = Math[dir === 'BUY' ? 'min' : 'max'](
          sweep.wickExtreme,
          m5Res.structureExtreme || sweep.wickExtreme
        );
      } else if (m15Res.bosConfirmed && m15Res.fvg) {
        selectedMode = 'M15_CONFIRMED';
        activeFvg = m15Res.fvg;
        selectedStructureExtreme = m15Res.structureExtreme || sweep.wickExtreme;
      }
    } else if (entryPolicy === 'M5_WITH_M15_CONTEXT') {
      if (m5Res.bosConfirmed && m5Res.fvg && m15ContextAligned) {
        selectedMode = 'M5_CONFIRMED';
        activeFvg = m5Res.fvg;
        selectedStructureExtreme = Math[dir === 'BUY' ? 'min' : 'max'](
          sweep.wickExtreme,
          m5Res.structureExtreme || sweep.wickExtreme
        );
      }
    } else {
      // LIVE_ADAPTIVE: prefer the fresher / closer intraday FVG so M5 active setups aren't delayed by distant older M15 gaps
      const m15Valid = Boolean(m15Res.bosConfirmed && m15Res.fvg);
      const m5Valid = Boolean(m5Res.bosConfirmed && m5Res.fvg && m15ContextAligned);

      if (m15Valid && m5Valid) {
        const m15Fvg = m15Res.fvg!;
        const m5Fvg = m5Res.fvg!;
        const m15Dist = Math.abs(currentPrice - (dir === 'BUY' ? m15Fvg.top : m15Fvg.bottom));
        const m5Dist = Math.abs(currentPrice - (dir === 'BUY' ? m5Fvg.top : m5Fvg.bottom));
        const useM5 = m5Fvg.formedAt > m15Fvg.formedAt || m5Dist < m15Dist;

        if (useM5) {
          selectedMode = 'M5_CONFIRMED';
          activeFvg = m5Fvg;
          selectedStructureExtreme = Math[dir === 'BUY' ? 'min' : 'max'](
            sweep.wickExtreme,
            m5Res.structureExtreme || sweep.wickExtreme
          );
        } else {
          selectedMode = 'M15_CONFIRMED';
          activeFvg = m15Fvg;
          selectedStructureExtreme = Math[dir === 'BUY' ? 'min' : 'max'](
            sweep.wickExtreme,
            m15Res.structureExtreme || sweep.wickExtreme
          );
        }
      } else if (m15Valid) {
        selectedMode = 'M15_CONFIRMED';
        activeFvg = m15Res.fvg;
        selectedStructureExtreme = Math[dir === 'BUY' ? 'min' : 'max'](
          sweep.wickExtreme,
          m15Res.structureExtreme || sweep.wickExtreme
        );
      } else if (m5Valid) {
        selectedMode = 'M5_CONFIRMED';
        activeFvg = m5Res.fvg;
        selectedStructureExtreme = Math[dir === 'BUY' ? 'min' : 'max'](
          sweep.wickExtreme,
          m5Res.structureExtreme || sweep.wickExtreme
        );
      }
    }

    if (selectedMode && activeFvg) {
      // Compute SL with dynamic buffer: max(0.5 * M15 ATR, pairMinBuffer)
      const m15Atr = computeATR(m15Closed, 14);
      const halfAtrPips = priceToPips(pair, m15Atr * 0.5);
      const slBufferPips = Number(
        Math.max(halfAtrPips, PAIR_SPECS[pair].minSlBufferPips).toFixed(1)
      );
      const bufferPrice = pipsToPrice(pair, slBufferPips);

      const stopLoss =
        dir === 'BUY'
          ? roundPrice(pair, Math.min(selectedStructureExtreme, activeFvg.bottom) - bufferPrice)
          : roundPrice(pair, Math.max(selectedStructureExtreme, activeFvg.top) + bufferPrice);

      // Proximal FVG entry fills reliably intraday; if live price is already in/at the FVG zone, activate immediately at market!
      const proximalEntry = dir === 'BUY' ? activeFvg.top : activeFvg.bottom;
      const execPrice = dir === 'BUY' ? liveAsk : liveBid;
      const immediateZoneTol = Math.max(pipsToPrice(pair, Math.max(spreadPips * 1.5, 4)), m15Atr * 0.4);
      const inImmediateZone =
        dir === 'BUY'
          ? execPrice <= activeFvg.top + immediateZoneTol && execPrice > stopLoss
          : execPrice >= activeFvg.bottom - immediateZoneTol && execPrice < stopLoss;

      const entryPrice = inImmediateZone ? roundPrice(pair, execPrice) : proximalEntry;
      const riskPrice = Math.abs(entryPrice - stopLoss);
      const riskPips = Number(priceToPips(pair, riskPrice).toFixed(1));
      const tp1 =
        dir === 'BUY'
          ? roundPrice(pair, entryPrice + riskPrice * 1.5)
          : roundPrice(pair, entryPrice - riskPrice * 1.5);
      const tp2 =
        dir === 'BUY'
          ? roundPrice(pair, entryPrice + riskPrice * 3.0)
          : roundPrice(pair, entryPrice - riskPrice * 3.0);

      // Verify entry availability (price hasn't invalidated SL or already hit TP1)
      const priceValidForEntry =
        dir === 'BUY'
          ? currentPrice > stopLoss && currentPrice < tp1
          : currentPrice < stopLoss && currentPrice > tp1;

      if (!priceValidForEntry || riskPips < 4 || riskPips > 120) {
        classification = 'INVALID SETUP';
        f4Detail = 'FVG entry invalidated by current price or risk bounds';
      } else {
        classification = selectedMode === 'M15_CONFIRMED' ? 'M15 CONFIRMED' : 'M5 CONFIRMED';
        f4Detail = `${activeFvg.timeframe} BOS + ${activeFvg.sizePips}p FVG ${inImmediateZone ? 'Market Active' : 'Limit'} @ ${entryPrice}`;

        if (f5Passed) {
          newSignal = {
            id: `sig_${pair.replace('/', '')}_${nowMs}_${selectedMode}`,
            pair,
            direction: dir,
            classification,
            entryMode: selectedMode,
            status: inImmediateZone ? 'ACTIVE' : 'PENDING',
            entryPrice,
            stopLoss,
            activeStopLoss: stopLoss,
            takeProfit1: tp1,
            takeProfit2: tp2,
            riskPips,
            slBufferPips,
            spreadPips,
            pnlPips: 0,
            rMultiple: 0,
            session,
            createdAt: nowMs,
            expiresAt: nowMs + PENDING_EXPIRATION_MS,
            activatedAt: inImmediateZone ? nowMs : undefined,
            rationale: `H4 ${dir} trend · H1 OB (${f2.activeZone.impulseAtrRatio}x ATR) · ${sweep.method} · ${classification} FVG (${activeFvg.sizePips}p)`,
            orderBlock: f2.activeZone,
            fvg: activeFvg,
            sweep,
          };
        }
      }
    } else if (!m15Bos && !m5Bos) {
      classification = 'WAITING FOR M5 BOS';
      f4Detail = 'Filters 1–3 aligned; awaiting closed M5/M15 Break of Structure';
    } else {
      classification = 'WAITING FOR FVG';
      f4Detail =
        m5Res.rejectReason ||
        m15Res.rejectReason ||
        'BOS detected; awaiting valid unfilled Fair Value Gap';
    }
  }

  return {
    bias: f1.bias,
    classification,
    ema50H4: f1.ema50Series.slice(-120),
    ema200H4: f1.ema200Series.slice(-120),
    newSignal,
    filters: {
      filter1: {
        passed: f1.passed,
        bias: f1.bias,
        price: roundPrice(pair, f1.price),
        ema50: roundPrice(pair, f1.ema50),
        ema200: roundPrice(pair, f1.ema200),
        detail: f1.detail,
      },
      filter2: {
        passed: Boolean(f2.activeZone),
        activeZone: f2.activeZone,
        zonesFound: f2.zones.length,
        detail: f2.activeZone
          ? `Fresh ${f2.activeZone.direction} OB (${f2.activeZone.impulseAtrRatio}x ATR, ${f2.activeZone.touches}/2 touches)`
          : 'No unmitigated H1 OB > 1.5x ATR in 100-bar lookback',
      },
      filter3: {
        passed: Boolean(sweep),
        sweep,
        detail: sweep
          ? `${sweep.method.replace(/_/g, ' ')} @ ${sweep.sweptLevel}`
          : 'No recent liquidity sweep inside active H1 OB',
      },
      filter4: {
        passed: classification === 'M15 CONFIRMED' || classification === 'M5 CONFIRMED',
        classification,
        m15Bos,
        m5Bos,
        activeFvg,
        detail: f4Detail,
      },
      filter5: {
        passed: f5Passed,
        session,
        inKillzone,
        newsBlocked: news.blocked,
        newsDetail: news.detail,
        dailySignalsUsed,
        dailyLosses,
        halted,
        detail: f5Detail,
      },
    },
  };
}
