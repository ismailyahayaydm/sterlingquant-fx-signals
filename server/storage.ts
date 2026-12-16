import fs from 'fs';
import os from 'os';
import path from 'path';

function getDataDirectory(): string {
  const baseDir = process.env.VERCEL
    ? path.join(os.tmpdir(), 'sterlingquant-data')
    : path.resolve(process.cwd(), '.data');
  if (!fs.existsSync(baseDir)) {
    fs.mkdirSync(baseDir, { recursive: true });
  }
  return baseDir;
}

export function resolveDataFile(filename: string): string {
  const safeName = path.basename(filename);
  const baseDir = getDataDirectory();
  const resolved = path.resolve(baseDir, safeName);
  if (!resolved.startsWith(baseDir + path.sep)) {
    throw new Error('Invalid storage path');
  }
  return resolved;
}

export function readJsonFile<T>(filename: string, fallback: T): T {
  try {
    const filePath = resolveDataFile(filename);
    if (!fs.existsSync(filePath)) {
      return fallback;
    }
    const raw = fs.readFileSync(filePath, 'utf-8');
    if (!raw.trim()) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeJsonFile(filename: string, data: unknown): void {
  try {
    const filePath = resolveDataFile(filename);
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
  } catch (err) {
    console.warn(`[storage] Failed writing ${filename}:`, err instanceof Error ? err.message : err);
  }
}
