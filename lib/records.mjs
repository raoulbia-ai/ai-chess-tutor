// The game log and the feedback inbox as rolling windows (server.mjs): records older than CHESS_RETENTION_DAYS
// (365 by default) go, and a file that reaches its size limit loses its oldest records until it is at 80% of it.
// A record is one line; `timeOf(line)` gives its time in milliseconds.
import { readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';

export function full({ file, maxBytes }) { try { return statSync(file).size >= maxBytes; } catch { return false; } }
export function prune({ file, maxBytes, timeOf }, now = Date.now()) {
  let text;
  try { text = readFileSync(file, 'utf8'); } catch { return; }
  const lines = text.split('\n').filter(Boolean);
  const cutoff = now - (Number(process.env.CHESS_RETENTION_DAYS) || 365) * 86_400_000;
  // A line whose time cannot be read is kept: deleting it would lose data on a parsing slip.
  let kept = lines.filter(line => !(timeOf(line) < cutoff));
  let bytes = kept.reduce((sum, line) => sum + Buffer.byteLength(line) + 1, 0);
  if (bytes >= maxBytes) {
    let drop = 0;
    while (drop < kept.length && bytes > maxBytes * 0.8) bytes -= Buffer.byteLength(kept[drop++]) + 1;
    kept = kept.slice(drop);
  }
  if (kept.length === lines.length) return;
  const temporary = new URL(`${file.pathname.split('/').at(-1)}.tmp`, file);
  writeFileSync(temporary, kept.map(line => line + '\n').join(''), { encoding: 'utf8', mode: 0o600 });
  renameSync(temporary, file);
}
