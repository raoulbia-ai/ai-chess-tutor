import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { full, prune } from '../lib/records.mjs';

const day = 86_400_000, now = Date.parse('2026-12-11T00:00:00Z');
const timeOf = line => Date.parse(line.slice(1, line.indexOf(']')));
const line = (daysAgo, text = 'x') => `[${new Date(now - daysAgo * day).toISOString()}] ${text}`;
function file(lines) {
  const url = pathToFileURL(join(mkdtempSync(join(tmpdir(), 'records-')), 'log.txt'));
  writeFileSync(url, lines.map(l => l + '\n').join(''));
  return url;
}
const read = url => readFileSync(url, 'utf8').split('\n').filter(Boolean);

test('records older than the retention period are deleted; unreadable ones are kept', () => {
  const url = file([line(400, 'old'), 'no time here', line(10, 'recent')]);
  prune({ file: url, maxBytes: 1e6, timeOf }, now);
  assert.deepEqual(read(url), ['no time here', line(10, 'recent')]);
});

test('a full file loses its oldest records until it is at 80% of its limit', () => {
  const lines = Array.from({ length: 100 }, (_, i) => line(100 - i, String(i).padStart(3, '0')));
  const url = file(lines);
  const size = Buffer.byteLength(lines.join('\n') + '\n');
  const record = { file: url, maxBytes: size, timeOf };
  assert.equal(full(record), true);
  prune(record, now);
  const kept = read(url);
  assert.ok(Buffer.byteLength(kept.join('\n') + '\n') <= size * 0.8);
  assert.equal(kept.at(-1), lines.at(-1));
  assert.equal(kept.length, 80);
  assert.equal(full(record), false);
});

test('a missing file is left alone', () => {
  assert.doesNotThrow(() => prune({ file: pathToFileURL(join(tmpdir(), 'no-such-records.txt')), maxBytes: 10, timeOf }, now));
});
