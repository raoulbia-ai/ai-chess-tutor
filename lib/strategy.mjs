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

const strategies = {
  london: {
    name: 'London System',
    summary: 'A set-up you can play against almost anything Black does. Your pawns form a solid chain on c3, d4 and e3, your bishops aim at Black’s king from f4 and d3, and a knight jumps to e5.',
    aim: 'Once your pieces are out, put a knight on e5 and turn toward Black’s king, or open the centre with e4.',
    setup: [
      { piece: 'p', from: 'd2', to: 'd4', idea: 'take the centre with your d-pawn', why: 'it claims the centre and opens the c1–h6 diagonal for your dark-squared bishop.' },
      { piece: 'b', from: 'c1', to: 'f4', idea: 'bring your dark-squared bishop out to f4', why: 'in the London this bishop comes out before e3: once your e-pawn is on e3, the bishop would be shut in behind its own pawns.' },
      { piece: 'p', from: 'e2', to: 'e3', idea: 'support d4 with your e-pawn on e3', why: 'it protects d4 and opens the way for your other bishop to d3.' },
      { piece: 'n', from: 'g1', to: 'f3', idea: 'develop your knight to f3', why: 'it covers e5, the square your plan is built around, and clears the way to castle.' },
      { piece: 'p', from: 'c2', to: 'c3', idea: 'complete the pawn chain with c3', why: 'with pawns on c3, d4 and e3 your centre protects itself: Black can hit d4 with …c5 or …e5 and it still stands.' },
      { piece: 'b', from: 'f1', to: 'd3', idea: 'bring your light-squared bishop to d3', why: 'from d3 it aims at h7, the square in front of Black’s king once Black castles short.' },
      { piece: 'n', from: 'b1', to: 'd2', idea: 'develop your queen’s knight to d2', why: 'on d2 it backs up e4 and e5 later; on c3 it would block your c-pawn.' },
      { piece: 'k', from: 'e1', to: 'g1', idea: 'castle short', why: 'your king goes behind its pawns, and your rook comes toward the centre.' },
    ],
    plan: [
      { piece: 'n', to: 'e5', idea: 'put a knight on e5', why: 'on e5 it is backed by your d4 pawn and reaches f7 and d7 in Black’s camp. If Black trades it off, you take back with a pawn, and that pawn on e5 takes d6 and f6 away from Black’s pieces.' },
      { piece: 'p', from: ['e3', 'e2'], to: 'e4', idea: 'open the centre with e4', why: 'with your pieces out, e4 opens lines where your bishops and queen already aim. Open lines favour the side that is better developed.' },
    ],
  },
  kia: {
    name: 'King’s Indian Attack',
    summary: 'A set-up that keeps your king very safe while you prepare. Your bishop on g2 guards your king and looks at the centre; then you push e4 and e5 to gain space and turn toward Black’s king.',
    aim: 'Back the e-pawn with a rook on e1, push it to e5 for space, and bring the h-pawn up against Black’s king. It is slower than a direct attack, so patience counts.',
    setup: [
      { piece: 'n', from: 'g1', to: 'f3', idea: 'develop your knight to f3', why: 'it controls e5 and d4 and clears the way to castle.' },
      { piece: 'p', from: 'g2', to: 'g3', idea: 'push your g-pawn to g3', why: 'it makes a home for your bishop on g2.' },
      { piece: 'b', from: 'f1', to: 'g2', idea: 'put your bishop on g2', why: 'on g2 it looks down the long diagonal at the centre and Black’s queenside, and it guards your king after castling.' },
      { piece: 'k', from: 'e1', to: 'g1', idea: 'castle short', why: 'your king tucks in behind the g2 bishop and its pawns, and your rook comes toward the centre.' },
      { piece: 'p', from: 'd2', to: 'd3', idea: 'play d3', why: 'it supports the e4 push and opens the diagonal for your other bishop.' },
      { piece: 'n', from: 'b1', to: 'd2', idea: 'develop your queen’s knight to d2', why: 'on d2 it backs up e4 and leaves your c-pawn free to move.' },
      { piece: 'p', from: 'e2', to: 'e4', idea: 'take the centre with e4', why: 'with d3, the d2 knight and the g2 bishop behind it, your e-pawn takes the centre with support.' },
    ],
    plan: [
      { piece: 'r', from: ['f1'], to: 'e1', idea: 'put a rook on e1', why: 'it backs up your e-pawn, so the push to e5 becomes possible.' },
      { piece: 'p', from: ['e4'], to: 'e5', idea: 'push your e-pawn to e5', why: 'it takes space and drives a knight away from f6, where it defends Black’s king. Behind the pawn your pieces have room to swing to the kingside.' },
      { piece: 'p', from: ['h2', 'h3'], to: 'h4', idea: 'advance your h-pawn', why: 'it heads for Black’s king to break open its pawn cover, while your own king stays safe behind the g2 bishop.' },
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
      if (stepStatus(board, step) !== 'open') continue;
      const move = legal.find(m => step.piece === 'k' ? m.flags.includes('k') : m.from === step.from && m.to === step.to);
      if (move) found.push({ kind: 'setup', item: step, move });
    }
  }
  for (const idea of s.plan) {
    const there = board.get(idea.to);
    if (there?.type === idea.piece && there.color === 'w') continue;
    const move = legal.find(m => m.piece === idea.piece && m.to === idea.to && (!idea.from || idea.from.includes(m.from)) && !m.promotion);
    if (move) found.push({ kind: 'plan', item: idea, move });
  }
  return found;
}

// The plan move to suggest now, if any: the first one in the strategy's order that the engine rates within
// `tolerance` of its best move. `now` is the engine analysis of the position (top lines); `evaluate(fen, uci)`
// searches one move. Returns { choice, skipped }: `skipped` is the next set-up step when it is legal but clearly
// worse here, so the tutor can say why the plan waits.
export async function strategyChoice(fen, now, id, evaluate) {
  const s = strategies[id];
  const best = now?.variations?.[0];
  if (!s || !best?.steps?.[0] || best.score.type === 'mate') return { choice: null, skipped: null };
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
      return { choice: { ...candidate, line, loss, sans: line.steps.map(step => step.san), engineBest: first.san, name: s.name, text: choiceText(s, candidate, fen) }, skipped };
    }
    if (!skipped && candidate.kind === 'setup') skipped = { ...candidate, loss, name: s.name };
  }
  return { choice: null, skipped };
}

function choiceText(s, candidate, fen) {
  const label = candidate.kind === 'setup' ? `the next step in your ${s.name} set-up is to ${candidate.item.idea}` : `the ${s.name} plan is to ${candidate.item.idea}`;
  const here = boardFacts(fen, candidate.move);
  return `Your plan: ${label}.${here ? ` ${here}` : ''} Why it belongs to the plan: ${candidate.item.why}`;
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
  ? ` Your ${skipped.name} set-up can wait: ${skipped.move.san} is not good in this position, so the move above comes first.`
  : '';

// How the game followed the plan, for the game review: set-up steps completed (and by which move), steps that
// became impossible, and the middlegame ideas played. Pure chess.js, no engine.
export function planReview(moves, id, startFen) {
  const s = strategies[id];
  if (!s) return '';
  const game = new Chess(startFen);
  const reached = new Map(), played = [];
  for (const san of moves) {
    let move;
    try { move = game.move(san); } catch { break; }
    if (move.color !== 'w') continue;
    const number = Number(move.before.split(' ')[5]);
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
    : ` Its middlegame ${s.plan.length > 1 ? 'ideas' : 'idea'} (${s.plan.map(i => i.idea).join('; ')}) did not come up. Next game, look for a moment to play ${s.plan.length > 1 ? 'one' : 'it'} once your pieces are out.`;
  return `Your plan, the ${s.name}: ${built}${ideas}`;
}
