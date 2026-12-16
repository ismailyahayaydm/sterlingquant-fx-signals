import type { IncomingMessage, ServerResponse } from 'http';
import { PAIRS } from '../server/constants.js';
import { runEngineTick } from '../server/engineService.js';

export default async function handler(_req: IncomingMessage, res: ServerResponse & { status: (code: number) => any; json: (data: unknown) => void }) {
  try {
    const snapshot = await runEngineTick();
    const quotes: Record<string, unknown> = {};
    for (const pair of PAIRS) {
      quotes[pair] = snapshot.pairs[pair].quote;
    }
    res.status(200).json({
      quotes,
      feedHealth: snapshot.feedHealth,
      dailyStats: snapshot.dailyStats,
      serverTime: snapshot.serverTime,
    });
  } catch (err) {
    console.error('[vercel api/quotes] error:', err);
    res.status(500).json({ error: 'Failed to fetch quotes' });
  }
}
