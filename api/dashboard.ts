import type { IncomingMessage, ServerResponse } from 'http';
import { runEngineTick } from '../server/engineService.js';

export default async function handler(_req: IncomingMessage, res: ServerResponse & { status: (code: number) => any; json: (data: unknown) => void }) {
  try {
    const snapshot = await runEngineTick();
    res.status(200).json(snapshot);
  } catch (err) {
    console.error('[vercel api/dashboard] error:', err);
    res.status(500).json({ error: 'Failed to initialize dashboard snapshot' });
  }
}
