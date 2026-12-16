import type { IncomingMessage, ServerResponse } from 'http';
import { isValidPair } from '../server/constants.js';
import { ensureEngineInitialized } from '../server/engineService.js';
import { getCandlesForPair } from '../server/marketData.js';
import type { Timeframe } from '../src/types/trading.js';

const VALID_TF = new Set<Timeframe>(['M5', 'M15', 'H1', 'H4']);

export default async function handler(
  req: IncomingMessage & { query?: Record<string, string | undefined> },
  res: ServerResponse & { status: (code: number) => any; json: (d: unknown) => void }
) {
  try {
    const pair = String(req.query?.pair || 'GBP/USD');
    const timeframe = String(req.query?.timeframe || 'M15').toUpperCase() as Timeframe;
    if (!isValidPair(pair) || !VALID_TF.has(timeframe)) {
      res.status(400).json({ error: 'Invalid pair or timeframe' });
      return;
    }
    await ensureEngineInitialized();
    const candles = getCandlesForPair(pair, timeframe);
    res.status(200).json({ pair, timeframe, candles: candles.slice(-300) });
  } catch (err) {
    console.error('[vercel api/candles] error:', err);
    res.status(500).json({ error: 'Failed to load candles' });
  }
}
