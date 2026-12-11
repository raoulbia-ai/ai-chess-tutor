import { test } from 'node:test';
import assert from 'node:assert/strict';

const { recordGame, ratingSummary, sanitizeRecord } = await import('../lib/rating.mjs');
const win = 'e4 e5 Bc4 Nc6 Qh5 Nf6 Qxf7#'.split(' ');
const id = n => `00000000-0000-0000-0000-00000000000${n}`;

test('a finished game without takebacks is rated once; practice games are not', () => {
  const first = recordGame({ gameId: id(1), moves: win, opponents: ['maia-1500'], takebacks: 0, record: {} }, [1500]);
  assert.equal(first.rated, true);
  assert.equal(first.after, 1520);
  let record = first.record;
  assert.equal(recordGame({ gameId: id(1), moves: win, opponents: ['maia-1500'], takebacks: 0, record }, [1500]).duplicate, true);
  const practice = recordGame({ gameId: id(2), moves: win, opponents: ['maia-1500'], takebacks: 1, record }, [1500]);
  assert.match(practice.reason, /took back/);
  record = practice.record;
  assert.match(recordGame({ gameId: id(3), moves: win, opponents: ['maia-1500', 'stockfish'], takebacks: 0, record }, [1500]).reason, /opponent changed/);
  // A practice game is remembered, so sending it again is a duplicate.
  assert.equal(recordGame({ gameId: id(2), moves: win, opponents: ['maia-1500'], takebacks: 0, record }, [1500]).duplicate, true);
  assert.equal(ratingSummary(record).games, 1);
  assert.equal(ratingSummary(record).wins, 1);
});

test('each record is separate: one player’s games do not change another’s rating', () => {
  const mine = recordGame({ gameId: id(4), moves: win, opponents: ['maia-1500'], takebacks: 0, record: {} }, [1500]).record;
  assert.equal(ratingSummary(mine).games, 1);
  assert.equal(ratingSummary({}).games, 0);
  assert.equal(ratingSummary(undefined).rating, 1500);
});

test('a damaged or forged record is cleaned up rather than trusted', () => {
  assert.deepEqual(sanitizeRecord({ rating: 99999, games: [] }), { rating: 1500, games: [], seen: [] });
  assert.deepEqual(sanitizeRecord('nonsense'), { rating: 1500, games: [], seen: [] });
  const cleaned = sanitizeRecord({ rating: 1600, games: [{ result: 2, before: 1500, after: 1600, opponentRating: 1500 }, { gameId: 'x', result: 1, before: 1500, after: 1520, opponentRating: 1500, opponent: 'Human-like', date: 'never' }], seen: [5, 'y'] });
  assert.equal(cleaned.games.length, 1);
  assert.equal(cleaned.games[0].date, new Date(0).toISOString());
  assert.deepEqual(cleaned.seen, ['y']);
});

test('an earlier ratings.json can be used as a browser record unchanged', () => {
  const file = { rating: 1532.4, games: [{ gameId: id(5), date: '2026-12-01T10:00:00.000Z', opponent: 'Human-like', opponentRating: 1500, result: 1, before: 1512.4, after: 1532.4 }], seen: [id(5)] };
  assert.equal(ratingSummary(file).rating, 1532);
  assert.equal(recordGame({ gameId: id(5), moves: win, opponents: ['maia-1500'], takebacks: 0, record: file }, [1500]).duplicate, true);
});
