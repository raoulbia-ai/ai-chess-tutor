// Your playing rating, Elo-style, from finished games against opponents of known strength. The human-like
// opponents (Maia) play like Lichess players of their rating, so the scale is roughly Lichess's, not FIDE's.
// Reduced-strength Stockfish was measured against them: 30 games against Maia 1100, 1500 and 1900 scored
// 3, 3 and 0 out of 10, which puts it at about 1100.
// A game counts only when it was played to the end without takebacks and against one opponent; hints are fine.
// Each player's record lives in their own browser, not on the server: the browser sends it with a finished game and
// keeps the updated record that comes back. The server stores no ratings, so a public instance keeps no player data.
import { Chess } from 'chess.js';

const start = 1500, provisionalGames = 10;

export function opponentList(maiaRatings = []) {
  return [
    ...maiaRatings.map(rating => ({ id: `maia-${rating}`, name: 'Human-like', rating })),
    { id: 'stockfish', name: 'Stockfish, weakened', rating: 1100, approximate: true },
  ];
}

// A record sent by a browser, reduced to well-formed fields. Anything unusable starts a fresh record.
export function sanitizeRecord(value) {
  if (!value || typeof value !== 'object' || !Number.isFinite(value.rating) || value.rating < 100 || value.rating > 3500 || !Array.isArray(value.games)) return { rating: start, games: [], seen: [] };
  const number = (x, low, high) => Number.isFinite(x) && x >= low && x <= high;
  const games = value.games.slice(-500).filter(g => g && typeof g === 'object' && [0, 0.5, 1].includes(g.result)
    && number(g.before, 100, 3500) && number(g.after, 100, 3500) && number(g.opponentRating, 100, 3500))
    .map(g => ({ gameId: String(g.gameId ?? '').slice(0, 36), date: Number.isFinite(Date.parse(g.date)) ? new Date(g.date).toISOString() : new Date(0).toISOString(),
      opponent: String(g.opponent ?? '').slice(0, 40), opponentRating: g.opponentRating, result: g.result, before: g.before, after: g.after }));
  const seen = Array.isArray(value.seen) ? value.seen.filter(id => typeof id === 'string' && id.length <= 36).slice(-300) : [];
  return { rating: value.rating, games, seen };
}

export function ratingSummary(record) {
  const data = sanitizeRecord(record);
  const count = data.games.length;
  const tally = result => data.games.filter(game => game.result === result).length;
  return { rating: Math.round(data.rating), provisional: count < provisionalGames, games: count, wins: tally(1), draws: tally(0.5), losses: tally(0),
    recent: data.games.slice(-8).reverse().map(({ date, opponent, opponentRating, result, before, after }) => ({ date, opponent, opponentRating, result, change: Math.round(after) - Math.round(before) })) };
}

// Records a finished game once in `record`, the player's record from their browser. `opponents` are the opponents
// that actually played Black's moves in this game. The updated record comes back as `record`.
export function recordGame({ gameId, moves, opponents = [], takebacks = 0, record }, maiaRatings) {
  const game = new Chess();
  for (const move of moves) game.move(move);
  const data = sanitizeRecord(record);
  if (!game.isGameOver()) return { rated: false, reason: 'the game is not over', record: data };
  if (data.seen.includes(gameId) || data.games.some(entry => entry.gameId === gameId)) return { rated: false, reason: 'this game was already counted', duplicate: true, record: data };
  data.seen = [...data.seen, gameId].slice(-300);
  const known = opponentList(maiaRatings);
  const used = [...new Set(opponents)];
  const opponent = used.length === 1 ? known.find(entry => entry.id === used[0]) : null;
  let reason = '';
  if (takebacks > 0) reason = `you took back ${takebacks === 1 ? 'a move' : `${takebacks} moves`}, so it counts as practice`;
  else if (used.length > 1) reason = 'the opponent changed during the game';
  else if (!opponent) reason = 'the opponent’s strength is not known';
  if (reason) return { rated: false, reason, record: data };
  // From your side (White): 1 for a win, 0.5 for a draw, 0 for a loss.
  const result = game.isCheckmate() ? (game.turn() === 'b' ? 1 : 0) : 0.5;
  const before = data.rating;
  const expected = 1 / (1 + 10 ** ((opponent.rating - before) / 400));
  // Larger steps while the rating is still finding its level.
  const k = data.games.length < provisionalGames ? 40 : 20;
  data.rating = before + k * (result - expected);
  data.games.push({ gameId, date: new Date().toISOString(), opponent: opponent.name, opponentRating: opponent.rating, result, before, after: data.rating });
  return { rated: true, opponent: opponent.name, opponentRating: opponent.rating, result, before: Math.round(before), after: Math.round(data.rating), provisional: data.games.length < provisionalGames, record: data };
}
