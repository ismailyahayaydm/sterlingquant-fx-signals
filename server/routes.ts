import express, { type Request, type Response } from 'express';
import { PAIRS, isValidPair } from './constants.js';
import { backtestToCsv, runWalkForwardBacktest } from './backtest.js';
import {
  ensureEngineInitialized,
  getDashboardSnapshot,
  runEngineTick,
  signalsToCsv,
  subscribeDashboardStream,
} from './engineService.js';
import { getCandlesForPair } from './marketData.js';
import type { BacktestRequest, PairSymbol, Timeframe } from '../src/types/trading.js';

const VALID_TIMEFRAMES = new Set<Timeframe>(['M5', 'M15', 'H1', 'H4']);

export function parseBacktestParams(body: Record<string, unknown>): BacktestRequest {
  const rawPairs = Array.isArray(body.pairs)
    ? body.pairs.filter((p): p is PairSymbol => typeof p === 'string' && isValidPair(p))
    : undefined;

  const startDate = typeof body.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.startDate)
    ? body.startDate
    : undefined;
  const endDate = typeof body.endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.endDate)
    ? body.endDate
    : undefined;

  const riskNum = typeof body.riskPerTradePct === 'number' ? body.riskPerTradePct : Number(body.riskPerTradePct);
  const balNum = typeof body.initialBalance === 'number' ? body.initialBalance : Number(body.initialBalance);
  const spreadNum = typeof body.spreadMultiplier === 'number' ? body.spreadMultiplier : Number(body.spreadMultiplier);

  return {
    pairs: rawPairs && rawPairs.length > 0 ? rawPairs : PAIRS,
    startDate,
    endDate,
    riskPerTradePct: Number.isFinite(riskNum) ? riskNum : 1.0,
    initialBalance: Number.isFinite(balNum) ? balNum : 25000,
    spreadMultiplier: Number.isFinite(spreadNum) ? spreadNum : 1.0,
  };
}

export function createApiRouter() {
  const router = express.Router();

  router.get('/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', time: Date.now() });
  });

  router.get('/dashboard', async (_req: Request, res: Response) => {
    try {
      const snapshot = await runEngineTick();
      res.json(snapshot);
    } catch (err) {
      console.error('[api/dashboard] error:', err);
      res.status(500).json({ error: 'Failed to load dashboard snapshot' });
    }
  });

  router.get('/quotes', async (_req: Request, res: Response) => {
    try {
      const snapshot = await runEngineTick();
      const quotes: Record<string, unknown> = {};
      for (const pair of PAIRS) {
        quotes[pair] = snapshot.pairs[pair].quote;
      }
      res.json({
        quotes,
        feedHealth: snapshot.feedHealth,
        dailyStats: snapshot.dailyStats,
        serverTime: snapshot.serverTime,
      });
    } catch (err) {
      console.error('[api/quotes] error:', err);
      res.status(500).json({ error: 'Failed to fetch live quotes' });
    }
  });

  router.get('/quotes/stream', async (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    try {
      await ensureEngineInitialized();
      const initial = getDashboardSnapshot();
      res.write(`event: snapshot\ndata: ${JSON.stringify(initial)}\n\n`);
    } catch {
      // Initial tick will push next snapshot
    }

    const unsubscribe = subscribeDashboardStream((snapshot) => {
      res.write(`event: snapshot\ndata: ${JSON.stringify(snapshot)}\n\n`);
    });

    const heartbeat = setInterval(() => {
      res.write(`: keepalive ${Date.now()}\n\n`);
    }, 15000);

    req.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  });

  router.post('/tick', async (_req: Request, res: Response) => {
    try {
      const snapshot = await runEngineTick();
      res.json(snapshot);
    } catch (err) {
      console.error('[api/tick] error:', err);
      res.status(500).json({ error: 'Failed to run strategy tick' });
    }
  });

  router.get('/candles', async (req: Request, res: Response) => {
    try {
      const pairParam = String(req.query.pair || 'GBP/USD');
      const tfParam = String(req.query.timeframe || 'M15').toUpperCase() as Timeframe;
      if (!isValidPair(pairParam)) {
        res.status(400).json({ error: 'Invalid pair parameter' });
        return;
      }
      if (!VALID_TIMEFRAMES.has(tfParam)) {
        res.status(400).json({ error: 'Invalid timeframe parameter' });
        return;
      }
      await ensureEngineInitialized();
      const candles = getCandlesForPair(pairParam, tfParam);
      res.json({ pair: pairParam, timeframe: tfParam, candles: candles.slice(-300) });
    } catch (err) {
      console.error('[api/candles] error:', err);
      res.status(500).json({ error: 'Failed to load candles' });
    }
  });

  router.post('/backtest', async (req: Request, res: Response) => {
    try {
      const params = parseBacktestParams((req.body ?? {}) as Record<string, unknown>);
      const result = await runWalkForwardBacktest(params);
      res.json(result);
    } catch (err) {
      console.error('[api/backtest] error:', err);
      res.status(500).json({ error: 'Walk-forward backtest failed' });
    }
  });

  router.get('/backtest/csv', async (req: Request, res: Response) => {
    try {
      const queryPairs =
        typeof req.query.pairs === 'string'
          ? req.query.pairs.split(',').filter((p) => isValidPair(p))
          : undefined;
      const params = parseBacktestParams({
        pairs: queryPairs,
        startDate: req.query.startDate,
        endDate: req.query.endDate,
        riskPerTradePct: req.query.riskPerTradePct,
        initialBalance: req.query.initialBalance,
        spreadMultiplier: req.query.spreadMultiplier,
      });
      const result = await runWalkForwardBacktest(params);
      const csv = backtestToCsv(result);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="sterlingquant-backtest.csv"');
      res.send(csv);
    } catch (err) {
      console.error('[api/backtest/csv] error:', err);
      res.status(500).json({ error: 'Failed to export backtest CSV' });
    }
  });

  router.get('/signals/csv', async (_req: Request, res: Response) => {
    try {
      await ensureEngineInitialized();
      const snapshot = getDashboardSnapshot();
      const csv = signalsToCsv(snapshot.signals);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="sterlingquant-signals.csv"');
      res.send(csv);
    } catch (err) {
      console.error('[api/signals/csv] error:', err);
      res.status(500).json({ error: 'Failed to export signals CSV' });
    }
  });

  return router;
}
