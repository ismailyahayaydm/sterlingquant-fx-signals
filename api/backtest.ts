import type { IncomingMessage, ServerResponse } from 'http';
import { runWalkForwardBacktest } from '../server/backtest.js';
import { parseBacktestParams } from '../server/routes.js';

export default async function handler(
  req: IncomingMessage & { body?: Record<string, unknown> },
  res: ServerResponse & { status: (code: number) => any; json: (data: unknown) => void }
) {
  try {
    const params = parseBacktestParams(req.body ?? {});
    const result = await runWalkForwardBacktest(params);
    res.status(200).json(result);
  } catch (err) {
    console.error('[vercel api/backtest] error:', err);
    res.status(500).json({ error: 'Backtest execution failed' });
  }
}
