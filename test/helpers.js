import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const fixture = (name) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));

export async function tempDir(t) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'scsv-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

/** Builds CSV text from an array of arrays (cells are quoted when needed). */
export function csvText(rows, eol = '\n') {
  const cell = (v) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return rows.map((r) => r.map(cell).join(',')).join(eol) + eol;
}
