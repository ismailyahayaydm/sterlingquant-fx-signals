import type { IncomingMessage, ServerResponse } from 'http';
import { backtestToCsv, runWalkForwardBacktest } from '../../server/backtest.js';
import { isValidPair } from '../../server/constants.js';
import { parseBacktestParams } from '../../server/routes.js';

export default async function handler(
  req: IncomingMessage & { query?: Record<string, string | string[] | undefined> },
  res: ServerResponse & { status: (code: number) => any; setHeader: (k: string, v: string) => void; send: (b: string) => void; json: (d: unknown) => void }
) {
  try {
    const q = req.query ?? {};
    const queryPairs =
      typeof q.pairs === 'string'
        ? q.pairs.split(',').filter((p) => isValidPair(p))
        : undefined;
    const params = parseBacktestParams({
      pairs: queryPairs,
      startDate: q.startDate,
      endDate: q.endDate,
      riskPerTradePct: q.riskPerTradePct,
      initialBalance: q.initialBalance,
      spreadMultiplier: q.spreadMultiplier,
    });
    const result = await runWalkForwardBacktest(params);
    const csv = backtestToCsv(result);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="sterlingquant-backtest.csv"');
    res.status(200).send(csv);
  } catch (err) {
    console.error('[vercel api/backtest/csv] error:', err);
    res.status(500).json({ error: 'CSV export failed' });
  }
}
