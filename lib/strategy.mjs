// Game-long strategies. Each one is a White set-up to build in the opening and the middlegame ideas it leads to.
// The player gets one at random and keeps it for three games (public/app.js); the tutor follows it in the turn
// comment, in Show the move and in the game review.
// A strategy only chooses between moves the engine rates about the same. A plan move is suggested when it is within
// `tolerance` of Stockfish's best, the position is not decided yet, and the best move is quiet. Tactics, threats and
// recaptures come first: the turn comment and the hint deal with those before they ask for a plan.
import { Chess } from 'chess.js';
import { scoreValue } from './engine.mjs';
import { captureGain, moveEffects, pieceNames, values } from './analysis.mjs';

// Centipawns a plan move may give up against the engine's best move.
export const tolerance = 40;
// Set-up moves are suggested until this move number; after it the set-up is what it is.
const setupUntil = 15;
// Plan moves that are not among the engine's top lines need a search of their own: at most this many per position.
const maxSearches = 2;

// Board readings the plan's reasons depend on.
const at = (board, square, type, color) => { const p = board.get(square); return p?.type === type && p.color === color; };
const kingOf = (board, color) => board.board().flat().find(p => p?.type === 'k' && p.color === color)?.square;
const pawnOn = (board, square) => at(board, square, 'p', 'w');
// Black's king is castled short, or can still castle short.
const blackShort = board => { const k = kingOf(board, 'b'); return ['g8', 'h8'].includes(k) || (k === 'e8' && board.getCastlingRights('b').k); };
const whiteCanCastle = board => kingOf(board, 'w') === 'g1' || (kingOf(board, 'w') === 'e1' && board.getCastlingRights('w').k);
// A Black pawn on c5 or e5 that hits your d4 pawn.
const hitsD4 = board => pawnOn(board, 'd4') && ['c5', 'e5'].find(sq => at(board, sq, 'p', 'b'));
// The first piece on the diagonal from d3 toward h7, when it is a Black bishop.
const facingD3 = board => { for (const sq of ['e4', 'f5', 'g6', 'h7']) { const p = board.get(sq); if (p) return p.type === 'b' && p.color === 'b' ? sq : null; } return null; };
const bishopOn = (board, square) => at(board, square, 'b', 'w');
const kingWhere = board => { const k = kingOf(board, 'b'); return k === 'e8' ? 'still on e8' : `on ${k}`; };

// Each step's `why` is its general reason, shown in the popup. `reasons` adapt it to the board: the first one whose
// `when` holds gives the reason for this position, so a reason whose premise is gone (Black can no longer castle,
// your d4 pawn was traded) is never given. `ready` keeps a middlegame idea out until its target exists.
const strategies = {
  london: {
    name: 'London System',
    summary: 'A set-up you can play against almost anything Black does. Your pawns form a solid chain on c3, d4 and e3, your bishops aim at Black’s king from f4 and d3, and a knight jumps to e5.',
    aim: 'Once your pieces are out, put a knight on e5 and turn toward Black’s king, or open the centre with e4.',
    setup: [
      { piece: 'p', from: 'd2', to: 'd4', idea: 'take the centre with your d-pawn', why: 'it claims the centre and opens the c1–h6 diagonal for your dark-squared bishop.' },
      { piece: 'b', from: 'c1', to: 'f4', idea: 'bring your dark-squared bishop from c1 to f4', why: 'in the London this bishop comes out before e3: once your e-pawn is on e3, the bishop would be shut in behind its own pawns.' },
      { piece: 'p', from: 'e2', to: 'e3', idea: 'support d4 with your e-pawn on e3', why: 'it protects d4 and opens the way for your other bishop to d3.',
        reasons: [
          { when: b => bishopOn(b, 'f1') && hitsD4(b), why: (b, sq) => `Black’s pawn on ${sq} is hitting your pawn on d4: e3 protects it with a pawn, and opens the way for your other bishop to d3.` },
          { when: b => !bishopOn(b, 'f1'), why: b => pawnOn(b, 'd4') ? 'it protects d4 with a pawn, so your pieces are free for other work.' : 'it takes d4 and f4 under control with a pawn.' },
          { when: b => !pawnOn(b, 'd4'), why: () => 'it opens the way for your other bishop to d3.' },
        ] },
      { piece: 'n', from: 'g1', to: 'f3', idea: 'develop your knight to f3', why: 'it covers e5, the square your plan is built around, and clears the way to castle.',
        reasons: [{ when: b => !whiteCanCastle(b), why: () => 'it covers e5, the square your plan is built around.' }] },
      { piece: 'p', from: 'c2', to: 'c3', idea: 'complete the pawn chain with c3', why: 'with pawns on c3, d4 and e3 your centre protects itself: Black can hit d4 with …c5 or …e5 and it still stands.',
        reasons: [
          { when: hitsD4, why: (b, sq) => `Black’s pawn on ${sq} is hitting your pawn on d4: with c3, if Black takes on d4 you take back with a pawn and your centre stands.` },
          { when: b => !pawnOn(b, 'd4'), why: () => 'it keeps Black’s pieces off b4 and d4 and gives your queen the c2 square.' },
          { when: b => !pawnOn(b, 'e3'), why: () => 'it backs up d4 with a pawn and keeps Black’s pieces off b4.' },
        ] },
      { piece: 'b', from: 'f1', to: 'd3', idea: 'bring your light-squared bishop from f1 to d3', why: 'from d3 it aims at h7, the square in front of Black’s king once Black castles short.',
        reasons: [
          { when: facingD3, why: (b, sq) => `Black’s bishop on ${sq} is on the same diagonal: on d3 your bishop contests it, so Black has to trade it off or give way.` },
          { when: b => ['g8', 'h8'].includes(kingOf(b, 'b')) && at(b, 'h7', 'p', 'b'), why: () => 'from d3 it aims at h7, the pawn in front of Black’s castled king.' },
          { when: b => !blackShort(b), why: b => `Black’s king is ${kingWhere(b)} and cannot castle short, so h7 is no target: from d3 your bishop covers e4 instead, and backs up the e4 push later.` },
        ] },
      { piece: 'n', from: 'b1', to: 'd2', idea: 'develop your queen’s knight to d2', why: 'on d2 it backs up e4 and e5 later; on c3 it would block your c-pawn.',
        reasons: [
          { when: b => at(b, 'e4', 'n', 'b'), why: () => 'Black’s knight on e4 sits in your half of the board: from d2 your knight challenges it.' },
          { when: b => !pawnOn(b, 'c2'), why: () => 'on d2 it backs up e4 and e5 later.' },
        ] },
      { piece: 'k', from: 'e1', to: 'g1', idea: 'castle short', why: 'your king goes behind its pawns, and your rook comes toward the centre.',
        reasons: [{ when: b => !['f2', 'g2', 'h2'].every(sq => pawnOn(b, sq)), why: () => 'your king is safer on g1 than in the middle, and your rook comes toward the centre.' }] },
    ],
    // The plan stops fitting when its base is gone: then the tutor says so once and goes back to the position.
    off: [
      { when: b => !['d2', 'd3', 'd4', 'd5', 'd6'].some(sq => pawnOn(b, sq)), why: 'your d-pawn, the base of the London set-up, is gone' },
    ],
    plan: [
      { piece: 'n', to: 'e5', idea: 'put a knight on e5', why: 'on e5 it is backed by your d4 pawn and reaches f7 and d7 in Black’s camp. If Black trades it off, you take back with a pawn, and that pawn on e5 takes d6 and f6 away from Black’s pieces.',
        reasons: [{ when: b => !pawnOn(b, 'd4'), why: () => 'on e5 it reaches f7 and d7 in Black’s camp.' }] },
      { piece: 'p', from: ['e3', 'e2'], to: 'e4', idea: 'open the centre with e4', why: 'your bishops and knights are already developed. When pawns are exchanged on e4 or d5, files and diagonals through the centre open up, and your pieces can use them at once while Black’s are still getting out. Open lines favour the side that is better developed.',
        reasons: [{ when: b => !(bishopOn(b, 'd3') && bishopOn(b, 'f4')) || at(b, 'b1', 'n', 'w') || at(b, 'g1', 'n', 'w'), why: () => 'it takes more of the centre and opens lines for the pieces behind it.' }] },
    ],
  },
  kia: {
    name: 'King’s Indian Attack',
    summary: 'A set-up that keeps your king very safe while you prepare. Your bishop on g2 guards your king and looks at the centre; then you push e4 and e5 to gain space and turn toward Black’s king.',
    aim: 'Back the e-pawn with a rook on e1, push it to e5 for space, and bring the h-pawn up against Black’s king. It is slower than a direct attack, so patience counts.',
    setup: [
      { piece: 'n', from: 'g1', to: 'f3', idea: 'develop your knight to f3', why: 'it controls e5 and d4 and clears the way to castle.' },
      { piece: 'p', from: 'g2', to: 'g3', idea: 'push your g-pawn one square, from g2 to g3', why: 'it frees g2 for your bishop on f1, and once that bishop has moved you can castle.',
        // Only for the bishop: once it has left f1, the push would just loosen the king's cover.
        ready: b => bishopOn(b, 'f1'),
        reasons: [{ when: b => !whiteCanCastle(b), why: () => 'it frees g2 for your bishop on f1, where the bishop looks down the long diagonal.' },
          { when: b => at(b, 'f3', 'n', 'w') && at(b, 'f1', 'b', 'w'), why: () => 'it frees g2 for your bishop on f1, and once that bishop has moved you can castle. Your knight on f3 is not in the way: it stands beside the g-pawn’s path, not on it.' }] },
      { piece: 'b', from: 'f1', to: 'g2', idea: 'put your bishop on g2', why: 'on g2 it looks down the long diagonal at the centre and Black’s queenside, and it guards your king after castling.',
        reasons: [
          { when: b => at(b, 'd5', 'p', 'b') && !b.get('e4') && !b.get('f3') ? 'd5' : null, why: () => 'on g2 it aims down the long diagonal at Black’s pawn on d5, and it guards your king after castling.' },
          { when: b => at(b, 'f3', 'n', 'w') && whiteCanCastle(b), why: () => 'on g2 it guards your king after castling. Your knight on f3 stands in front of it for now; when the knight moves, the bishop looks down the long diagonal at the centre and Black’s queenside.' },
          { when: b => !whiteCanCastle(b), why: () => 'on g2 it looks down the long diagonal at the centre and Black’s queenside.' },
        ] },
      { piece: 'k', from: 'e1', to: 'g1', idea: 'castle short', why: 'your king tucks in behind the g2 bishop and its pawns, and your rook comes toward the centre.',
        reasons: [{ when: b => !bishopOn(b, 'g2'), why: () => 'your king is safer on g1 than in the middle, and your rook comes toward the centre.' }] },
      { piece: 'p', from: 'd2', to: 'd3', idea: 'play d3', why: 'it supports the e4 push and opens the diagonal for your other bishop.',
        reasons: [
          { when: b => !bishopOn(b, 'c1'), why: b => pawnOn(b, 'e4') ? 'it backs up your pawn on e4.' : 'it supports the e4 push.' },
          { when: b => pawnOn(b, 'e4'), why: () => 'it backs up your pawn on e4 and opens the diagonal for your other bishop.' },
        ] },
      { piece: 'n', from: 'b1', to: 'd2', idea: 'develop your queen’s knight to d2', why: 'on d2 it backs up e4 and leaves your c-pawn free to move.' },
      { piece: 'p', from: 'e2', to: 'e4', idea: 'take the centre with e4', why: 'with d3, the d2 knight and the g2 bishop behind it, your e-pawn takes the centre with support.',
        // Name only the supporters that are really there.
        reasons: [{ when: () => true, why: b => {
          const behind = [pawnOn(b, 'd3') && 'your pawn on d3', at(b, 'd2', 'n', 'w') && 'your knight on d2', at(b, 'g2', 'b', 'w') && 'your bishop on g2'].filter(Boolean);
          const challenge = at(b, 'd5', 'p', 'b') ? ' It also challenges Black’s pawn on d5.' : '';
          return `${behind.length ? `with ${list(behind)} behind it, ` : ''}your e-pawn takes the centre${behind.length ? ' with support' : ''}.${challenge}`;
        } }] },
    ],
    off: [
      { when: b => !['e2', 'e3', 'e4', 'e5', 'e6'].some(sq => pawnOn(b, sq)), why: 'your e-pawn, which the plan is built around, is gone' },
    ],
    plan: [
      { piece: 'r', from: ['f1'], to: 'e1', idea: 'put a rook on e1', why: 'it backs up your e-pawn, so the push to e5 becomes possible.',
        reasons: [{ when: b => !pawnOn(b, 'e4'), why: () => 'it puts a rook on the e-file, where your e-pawn will advance.' }] },
      { piece: 'p', from: ['e4'], to: 'e5', idea: 'push your e-pawn to e5', why: 'it takes space and drives a knight away from f6, where it defends Black’s king. Behind the pawn your pieces have room to swing to the kingside.',
        reasons: [{ when: b => !at(b, 'f6', 'n', 'b'), why: () => 'it takes space, and behind the pawn your pieces have room to swing to the kingside.' }] },
      { piece: 'p', from: ['h2', 'h3'], to: 'h4', idea: 'advance your h-pawn', why: 'it heads for Black’s king to break open its pawn cover, while your own king stays safe behind the g2 bishop.',
        reasons: [{ when: b => !(bishopOn(b, 'g2') && kingOf(b, 'w') === 'g1'), why: () => 'it heads for Black’s king to break open its pawn cover.' }],
        // Only once Black's king is on the kingside: otherwise the h-pawn has nothing to attack.
        ready: b => ['f8', 'g8', 'h8', 'g7', 'h7'].includes(kingOf(b, 'b')) },
    ],
  },
};

export const strategyIds = Object.keys(strategies);
export const strategyId = value => strategyIds.includes(value) ? value : null;
export const strategyName = id => strategies[id]?.name ?? '';

// What the client shows in the strategy popup.
export function strategyCatalogue() {
  return strategyIds.map(id => {
    const s = strategies[id];
    // Squares as well as the move, so the popup can draw each step of the set-up on a board.
    return { id, name: s.name, summary: s.summary, aim: s.aim,
      setup: s.setup.map(step => ({ move: setupSan(step), why: upper(step.why), from: step.from, to: step.to, castle: step.piece === 'k' })),
      targets: [...new Set(s.plan.map(idea => idea.to))] };
  });
}

const upper = text => text[0].toUpperCase() + text.slice(1);
const names = { p: '', n: 'N', b: 'B', r: 'R', q: 'Q', k: 'K' };
// The set-up step as it is usually written: d4, Bf4, Nbd2, O-O.
function setupSan(step) {
  if (step.piece === 'k') return 'O-O';
  if (step.piece === 'n' && step.from === 'b1' && step.to === 'd2') return 'Nbd2';
  return names[step.piece] + step.to;
}

// Where one set-up step stands on a board: 'done' (the piece is on its square), 'open' (still possible: the piece is
// at home) or 'gone' (the piece went elsewhere, was traded, or castling rights are lost).
export function stepStatus(board, step) {
  if (step.piece === 'k') {
    const king = board.get('g1');
    if (king?.type === 'k' && king.color === 'w') return 'done';
    return board.get('e1')?.type === 'k' && board.getCastlingRights('w').k ? 'open' : 'gone';
  }
  const there = board.get(step.to);
  if (there?.type === step.piece && there.color === 'w') return 'done';
  const home = board.get(step.from);
  return home?.type === step.piece && home.color === 'w' ? 'open' : 'gone';
}

const endgame = board => {
  const pieces = board.board().flat().filter(p => p && !['p', 'k'].includes(p.type));
  return (!pieces.some(p => p.type === 'q') && pieces.length <= 6) || pieces.length <= 4;
};

// The plan moves legal in this position, set-up first, in the strategy's order.
export function planMoves(fen, id) {
  const s = strategies[id];
  if (!s) return [];
  const board = new Chess(fen);
  if (board.turn() !== 'w' || board.isGameOver() || endgame(board)) return [];
  const legal = board.moves({ verbose: true });
  const found = [];
  if (Number(fen.split(' ')[5]) <= setupUntil) {
    for (const step of s.setup) {
      if (stepStatus(board, step) !== 'open' || (step.ready && !step.ready(board))) continue;
      const move = legal.find(m => step.piece === 'k' ? m.flags.includes('k') : m.from === step.from && m.to === step.to);
      if (move) found.push({ kind: 'setup', item: step, move });
    }
  }
  for (const idea of s.plan) {
    if (idea.ready && !idea.ready(board)) continue;
    const there = board.get(idea.to);
    if (there?.type === idea.piece && there.color === 'w') continue;
    const move = legal.find(m => m.piece === idea.piece && m.to === idea.to && (!idea.from || idea.from.includes(m.from)) && !m.promotion);
    if (move) found.push({ kind: 'plan', item: idea, move });
  }
  return found;
}

// Every step and idea of a plan with the reason it would give on this board, for the tests.
export const planReasons = (fen, id) => [...strategies[id].setup, ...strategies[id].plan].map(item => ({ item, text: reasonFor(item, new Chess(fen)).text }));

// The reason for a step or idea on this board: the first adapted reason whose premise holds, else the general one.
function reasonFor(item, board) {
  for (const [index, reason] of (item.reasons ?? []).entries()) {
    const found = reason.when(board);
    if (found) return { index, text: reason.why(board, found) };
  }
  return { index: -1, text: item.why };
}

// Why the plan no longer fits this board, or null while it does.
export function planOff(fen, id) {
  const s = strategies[id];
  if (!s) return null;
  const board = new Chess(fen);
  if (!board.board().flat().some(p => p?.type === 'q')) return 'the queens are off, so the attack on Black’s king that the plan builds toward is no longer the point';
  return s.off?.find(o => o.when(board))?.why ?? null;
}

// The plan move to suggest now, if any: the first one in the strategy's order that the engine rates within
// `tolerance` of its best move. `now` is the engine analysis of the position (top lines); `evaluate(fen, uci)`
// searches one move; `lastBlack` is Black's last move (chess.js verbose), so the tutor can say what it changed.
// Returns { choice, skipped }: `skipped` is the next set-up step when it is legal but clearly worse here, with the
// engine's line after it, so the tutor can say why the plan waits.
export async function strategyChoice(fen, now, id, evaluate, { lastBlack } = {}) {
  const s = strategies[id];
  const best = now?.variations?.[0];
  if (!s || !best?.steps?.[0] || best.score.type === 'mate' || planOff(fen, id)) return { choice: null, skipped: null };
  const board = new Chess(fen);
  if (board.isCheck()) return { choice: null, skipped: null };
  const top = scoreValue(best.score);
  // A decided position is about winning (or saving) it, not about a set-up.
  if (Math.abs(top) >= 300) return { choice: null, skipped: null };
  let first;
  try { first = new Chess(fen).move(best.steps[0].san); } catch { return { choice: null, skipped: null }; }
  // A capture or a check is the engine's point here: tactics first.
  if (first.captured || /[+#]$/.test(first.san)) return { choice: null, skipped: null };
  let searches = 0, skipped = null;
  for (const candidate of planMoves(fen, id)) {
    const uci = candidate.move.from + candidate.move.to + (candidate.move.promotion ?? '');
    let line = now.variations.find(v => v.steps[0]?.uci === uci);
    if (!line) {
      if (searches >= maxSearches || !evaluate) continue;
      searches++;
      line = (await evaluate(fen, uci).catch(() => null))?.variations?.[0];
    }
    if (!line?.steps?.length) continue;
    const loss = Math.max(0, top - scoreValue(line.score));
    if (loss <= tolerance) {
      return { choice: { ...candidate, line, loss, sans: line.steps.map(step => step.san), engineBest: first.san, name: s.name, text: choiceText(s, candidate, fen, lastBlack, skipped) }, skipped };
    }
    if (!skipped && candidate.kind === 'setup') skipped = { ...candidate, loss, line, name: s.name };
  }
  return { choice: null, skipped };
}

function choiceText(s, candidate, fen, lastBlack, skipped) {
  const started = s.setup.some(step => stepStatus(new Chess(fen), step) === 'done');
  const label = candidate.kind === 'setup' ? `the ${started ? 'next' : 'first'} step in your ${s.name} set-up is to ${candidate.item.idea}` : `the ${s.name} plan is to ${candidate.item.idea}`;
  const here = [otherBishop(fen, candidate.move), boardFacts(fen, candidate.move)].filter(Boolean).join(' ');
  const reason = reasonFor(candidate.item, new Chess(fen));
  // When Black's last move is what changed the reason (…Kd7 gave up castling, …Bf5 came onto the diagonal), say so.
  let changed = false;
  try { changed = Boolean(lastBlack?.before) && reasonFor(candidate.item, new Chess(lastBlack.before)).index !== reason.index; } catch {}
  const later = skipped ? ` ${skipped.move.san} comes later: ${waitReason(skipped)}.` : '';
  return `Your plan: ${label}.${here ? ` ${here}` : ''} Why it belongs to the plan${changed ? `, after Black’s …${lastBlack.san}` : ''}: ${reason.text}${later}`;
}

// With one bishop already out, say which one this is: "light-squared" alone is easy to mix up.
function otherBishop(fen, move) {
  if (move.piece !== 'b') return '';
  const board = new Chess(fen);
  const other = board.board().flat().find(p => p?.type === 'b' && p.color === 'w' && p.square !== move.from);
  if (!other || other.square[1] === '1') return '';
  const shade = square => board.squareColor(square);
  return shade(other.square) === shade(move.from) ? '' : `This is the bishop that moves on ${shade(move.from)} squares; your ${shade(other.square)}-squared one is already out on ${other.square}.`;
}

// What goes wrong if the skipped set-up step is played now, read from the engine's line after it: Black's reply
// takes something, gives check or attacks something; otherwise the line itself.
export function waitReason(skipped) {
  const steps = skipped.line?.steps ?? [], reply = steps[1];
  const pawns = (skipped.loss / 100).toFixed(1);
  const cost = `Stockfish rates it ${pawns} ${pawns === '1.0' ? 'pawn' : 'pawns'} worse than the best move here`;
  let what = '';
  if (reply?.fen && steps[0]?.fen) {
    const before = new Chess(steps[0].fen), after = new Chess(reply.fen);
    if (reply.captured) what = `…${reply.san} takes your ${pieceNames[reply.captured]} on ${reply.to}`;
    else {
      // White pieces the reply newly attacks: anything worth more than the attacker, or left undefended.
      const hit = after.board().flat().filter(p => p?.color === 'w' && p.type !== 'k' && after.attackers(p.square, 'b').includes(reply.to)
        && !before.attackers(p.square, 'b').includes(reply.from) && (values[p.type] > values[reply.piece] || !after.attackers(p.square, 'w').length))
        .sort((a, b) => values[b.type] - values[a.type]).slice(0, 2);
      if (hit.length) what = `…${reply.san} attacks your ${list(hit.map(p => `${pieceNames[p.type]} on ${p.square}`))}`;
      else if (/[+#]$/.test(reply.san)) what = `…${reply.san} gives check`;
    }
  }
  if (!what && steps.length > 1) what = `the engine’s line goes ${steps.slice(0, 4).map(step => (step.color === 'b' ? '…' : '') + step.san).join(' ')}`;
  return `if you play it now, ${what ? `${what} (${cost})` : cost.replace('Stockfish rates it', `Stockfish rates ${skipped.move.san}`)}`;
}

const list = items => items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : items[0] ?? '';
// What the plan move does in this position, read from the board, so the advice is about this game and not only the
// set-up in general: the centre squares it covers, what it attacks or backs up, how many squares it gains, and which
// Black moves could attack it on its new square.
export function boardFacts(fen, move) {
  if (move.flags.includes('k') || move.flags.includes('q')) {
    const board = new Chess(fen);
    const open = ['d', 'e'].filter(f => ![2, 3, 4, 5, 6, 7].some(r => board.get(f + r)?.type === 'p'));
    return open.length ? `Here: the ${list(open)}-${open.length > 1 ? 'files are' : 'file is'} open, so your king should not stay in the middle.` : '';
  }
  const after = new Chess(move.after);
  const name = move.piece === 'p' ? `your ${move.from[0]}-pawn` : `your ${pieceNames[move.piece]}`;
  const covers = square => after.attackers(square, 'w').includes(move.to) && !after.get(square);
  const centre = ['d4', 'e4', 'd5', 'e5'].filter(covers);
  const effects = moveEffects(fen, move);
  // For a pawn, the pieces and pawns it now protects, whether or not they are attacked yet.
  const backs = move.piece === 'p'
    ? [-1, 1].map(df => String.fromCharCode(move.to.charCodeAt(0) + df) + (Number(move.to[1]) + 1)).filter(sq => /^[a-h][1-8]$/.test(sq) && after.get(sq)?.color === 'w' && after.get(sq).type !== 'k')
    : effects.defends.map(p => p.square);
  const does = [
    centre.length ? `controls ${list(centre)}` : '',
    effects.attacks.length ? `aims at Black’s ${pieceNames[effects.attacks[0].type]} on ${effects.attacks[0].square}` : '',
    backs.length ? `backs up your ${list(backs.map(sq => `${pieceNames[after.get(sq).type]} on ${sq}`))}` : '',
    move.piece !== 'p' && effects.to >= effects.from + 2 ? `reaches ${effects.to} squares instead of ${effects.from}` : '',
  ].filter(Boolean);
  // Black moves that would attack it there with something worth no more than it, pawns first. A move that simply
  // loses the attacking piece is no real chase.
  let chasers = [];
  if (move.piece !== 'p') {
    const attacked = board => board.attackers(move.to, 'b').filter(sq => values[board.get(sq).type] <= values[move.piece]);
    const already = attacked(after).length;
    chasers = after.moves({ verbose: true }).filter(m => !m.captured && !(m.flags.includes('k') || m.flags.includes('q')) && attacked(new Chess(m.after)).length > already && captureGain(m.after, m.to, 'w') <= 0)
      .sort((a, b) => values[a.piece] - values[b.piece]).slice(0, 2).map(m => `…${m.san}`);
  }
  const first = does.length ? `Here, on ${move.to} ${name} ${list(does)}.` : '';
  const watch = chasers.length ? ` Black could attack it there with ${chasers.join(' or ')}: before you move, know which square it would go to.` : '';
  return `${first}${watch}`.trim();
}

// A sentence for when the next set-up step is legal but clearly worse here.
export const waitText = skipped => skipped
  ? ` Your ${skipped.name} set-up can wait: ${waitReason(skipped).replace('if you play it now', `if you play ${skipped.move.san} now`)}. So the move above comes first.`
  : '';

// How the game followed the plan, for the game review: set-up steps completed (and by which move), steps that
// became impossible, and the middlegame ideas played. Pure chess.js, no engine.
export function planReview(moves, id, startFen) {
  const s = strategies[id];
  if (!s) return '';
  const game = new Chess(startFen);
  const reached = new Map(), played = [];
  let over = null;
  for (const san of moves) {
    let move;
    try { move = game.move(san); } catch { break; }
    if (move.color !== 'w') continue;
    const number = Number(move.before.split(' ')[5]);
    // A pawn taken and taken back ends nothing: only a plan that stays off counts.
    const why = planOff(move.after, id) && planOff(move.before, id);
    over = why ? over ?? { why, number } : null;
    for (const step of s.setup) if (!reached.has(step) && stepStatus(game, step) === 'done') reached.set(step, number);
    const idea = s.plan.find(i => i.piece === move.piece && i.to === move.to && (!i.from || i.from.includes(move.from)));
    if (idea && !played.some(p => p.idea === idea)) played.push({ idea, number, san: move.san });
  }
  const missing = s.setup.filter(step => !reached.has(step)).map(setupSan);
  const lastStep = Math.max(0, ...reached.values());
  const built = reached.size === s.setup.length
    ? `you completed the whole set-up by move ${lastStep}.`
    : reached.size ? `you built ${reached.size} of its ${s.setup.length} set-up moves (${missing.join(', ')} did not happen).`
    : 'the set-up did not get started.';
  const ideas = played.length
    ? ` In the middlegame you played ${played.map(p => `${p.san} (move ${p.number})`).join(' and ')}: ${played.length > 1 ? 'those are' : 'that is'} the plan at work.`
    // Once the plan's base is gone its ideas are no missed chance: say what ended the plan instead.
    : over ? ` You did not get to its middlegame ideas, and that is fine. From move ${over.number} on the plan no longer fitted: ${over.why.replace(' is gone', ' was gone').replace(' are off', ' were off').replace(' is no longer', ' was no longer')}.`
    : ` Its middlegame ${s.plan.length > 1 ? 'ideas' : 'idea'} (${s.plan.map(i => i.idea).join('; ')}) did not come up. Next game, look for a moment to play ${s.plan.length > 1 ? 'one' : 'it'} once your pieces are out.`;
  return `Your plan, the ${s.name}: ${built}${ideas}`;
}
