// End-of-game review: a quick engine pass over every White move, the costliest ones with what was missed, the
// moves you took back and whether taking them back was right, and the habit that would have prevented the
// mistakes. No model call.
import { Chess } from 'chess.js';
import { analyse, scoreValue } from './engine.mjs';
import { consequence, lineWithBoards, sacrifice } from './coach.mjs';
import { keyMotif, pieceNames, values } from './analysis.mjs';
import { positionalPoint } from './positional.mjs';
import { planReview } from './strategy.mjs';
import { middlegameReview } from './middlegame.mjs';

// Scores beyond about six pawns all mean "winning": a slower win is not a mistake worth reviewing, unless the
// move missed a large, concrete material win (checked separately below).
const capped = cp => Math.max(-600, Math.min(600, cp));
const wide = cp => Math.max(-2000, Math.min(2000, cp));
const at = move => `${move.before.split(' ')[5]}.${move.san}`;

// How one White move compares with the engine's best: both evaluations, and the engine lines behind them.
async function judge(move) {
  const before = (await analyse(move.before, { depth: 12, multipv: 1, plies: 8 })).variations[0];
  if (!before) return null;
  const after = new Chess(move.after);
  // After a mate or a draw by the rules there is nothing to search: the move kept what it had.
  const reply = after.isGameOver() ? null : (await analyse(move.after, { depth: 12, multipv: 1, plies: 8 })).variations[0];
  const bestCp = scoreValue(before.score);
  const playedCp = after.isCheckmate() ? 100000 : reply ? -scoreValue(reply.score) : 0;
  const mateMissed = before.score.type === 'mate' && before.score.value > 0 && before.score.value <= 3 && !(reply?.score.type === 'mate' && reply.score.value < 0) && !after.isCheckmate();
  const row = { move, before, reply, bestCp, playedCp, loss: capped(bestCp) - capped(playedCp), mateMissed, bigMiss: false };
  // Already winning, but the best move won a lot more material by force (a combination, a loose queen): the cap
  // hides it, yet it is exactly the kind of chance worth learning to see.
  // A longer forced mate that the move let slip, while already winning: worth knowing, but not a costly error.
  const keptMate = reply?.score.type === 'mate' && reply.score.value < 0;
  if (!mateMissed && before.score.type === 'mate' && before.score.value > 0 && before.score.value <= 5 && !keptMate && !after.isCheckmate()) row.slowMate = before.score.value;
  else if (!mateMissed && row.loss < 150 && wide(bestCp) - wide(playedCp) >= 100 && before.steps[0].san !== move.san) {
    const bestLine = lineWithBoards(move.before, before.steps.map(step => step.san), 6);
    const playedLine = lineWithBoards(move.before, [move.san, ...(reply?.steps.map(step => step.san) ?? [])], 6);
    if (bestLine.settledGain >= 3 && bestLine.settledGain !== Infinity && bestLine.settledGain - playedLine.settledGain >= 2) row.bigMiss = bestLine;
  }
  return row;
}

// The phase a move belongs to: the endgame once few pieces are left, the opening for the first ten moves.
function phaseOf(move) {
  const board = new Chess(move.before);
  const pieces = board.board().flat().filter(p => p && !['p', 'k'].includes(p.type)).length;
  return pieces <= 6 ? 'endgame' : Number(move.before.split(' ')[5]) <= 10 ? 'opening' : 'middlegame';
}

// The kinds of costly decision in a phase, as words.
function describeKinds(entries) {
  const count = kind => entries.filter(entry => entry.kind === kind).length;
  const said = [
    count('missed') + count('mate') ? `${count('missed') + count('mate') === 1 ? 'a winning move' : 'winning moves'} that went unplayed` : '',
    count('allowed') ? `${count('allowed') === 1 ? 'a move' : 'moves'} that let Black win material` : '',
    count('quiet') ? `${count('quiet') === 1 ? 'a quieter error' : 'quieter errors'} where a better plan was available` : '',
  ].filter(Boolean);
  return said.length > 1 ? `${said.slice(0, -1).join(', ')} and ${said.at(-1)}` : said[0];
}

// How the game ended and how well you played overall, in one or two sentences.
function overall(game, share, count, takebacks) {
  const result = game.isCheckmate() ? (game.turn() === 'b' ? 'You won by checkmate' : 'Black won by checkmate')
    : game.isStalemate() ? 'The game ended in stalemate' : game.isDraw() ? 'The game ended in a draw' : 'The game is over';
  const quality = share >= 80 ? 'a strong, consistent game' : share >= 60 ? 'a solid game with a few costly moments' : 'a game decided by a handful of big swings';
  return `${result}. Overall, ${quality}: ${share}% of your ${count} moves were at or near the engine’s level${takebacks ? `, with ${takebacks} ${takebacks === 1 ? 'move' : 'moves'} taken back` : ''}.`;
}

// Named tactics and plans, each with what it is, for the themes section.
const techniques = {
  fork: 'The fork: one piece attacks two at once, so the opponent can save only one. Knights and queens are the usual forking pieces.',
  pin: 'The pin: a piece cannot move without exposing a more valuable one behind it. Pinned pieces are targets: attack them again.',
  skewer: 'The skewer: a valuable piece is attacked and must move, leaving the piece behind it to be taken. It is a pin in reverse.',
  'discovered attack': 'The discovered attack: one piece moves out of the way and uncovers an attack by the piece behind it, making two threats in one move.',
  'discovered check': 'The discovered check: one piece moves and uncovers a check, so the opponent must answer the check while the moved piece does damage.',
  'removes defender': 'Removing the defender: take or chase away the piece that guards another, and the guarded piece falls.',
  'trapped piece': 'The trapped piece: a piece with no safe squares can be attacked and won. Look for pieces that have strayed to the edge.',
  'hanging piece': 'Loose pieces: a piece with no defender can be taken for free. Before each move, check which pieces on both sides are unguarded.',
  'mate threat': 'Mating attacks: a threat of mate forces the opponent to respond, so it can win material or the game.',
  combination: 'The combination: give up material first to force a sequence that wins more back. Count every capture to the end.',
  break: 'The pawn break: pushing a pawn to challenge the opponent’s pawns opens lines for your pieces.',
  outpost: 'The outpost: a square no enemy pawn can attack, ideal for a knight.',
  trade: 'Trading off the best enemy piece: an even trade that removes the opponent’s most active piece improves your position.',
};

// What the costly moves had in common, read from the game and the engine's numbers, so the review connects them
// instead of listing them: what Black had just done, how the game stood, which piece moved, when they came.
// A link is only stated when at least two costly moves share it (or one, for a missed chance Black handed you).
function patterns(history, rows) {
  const costly = rows.filter(row => row.mateMissed || row.bigMiss || row.slowMate || row.loss >= 150);
  if (costly.length < 2 && !costly.some(row => blackErred(rows, row))) return [];
  const previous = row => { const i = history.findIndex(m => m.before === row.move.before && m.san === row.move.san); return i > 0 ? history[i - 1] : null; };
  const attacked = (row, black) => {
    if (!black) return false;
    if (/[+#]$/.test(black.san)) return true;
    const before = new Chess(black.before), after = new Chess(black.after);
    return after.board().flat().some(p => p?.color === 'w' && p.type !== 'k' && after.attackers(p.square, 'b').includes(black.to) && !before.attackers(p.square, 'b').includes(black.from)
      && (values[p.type] > values[black.piece] || !after.attackers(p.square, 'w').length));
  };
  const count = test => costly.filter(test).length;
  const n = costly.length;
  const share = k => k === n ? (n === 2 ? 'Both' : `All ${n}`) : `${words[k] ?? k} of your ${n}`;
  const found = [];
  const captured = count(row => previous(row)?.captured);
  if (captured >= 2) found.push({ k: captured, text: `${share(captured)} costly moves came right after Black captured something. Why it happens: after a capture the board has changed in more than one place, and it is easy to look only at taking back. Habit: after every exchange, look at the whole board again before you move.` });
  const pressed = count(row => attacked(row, previous(row)));
  if (pressed >= 2) found.push({ k: pressed, text: `${share(pressed)} costly moves came right after Black gave check or attacked one of your pieces. Why it happens: under attack you look for a way out and stop looking at the rest of the board. Habit: list all your answers to the attack, including counter-attacks, before you choose one.` });
  const handed = costly.filter(row => blackErred(rows, row)).length;
  if (handed >= 1) found.push({ k: handed + 0.5, text: `${handed === 1 ? 'Once' : `${words[handed] ?? handed} times`}, Black had just made a mistake and your reply let the chance pass. Why it happens: a bad move by Black looks like any other move. Habit: after each Black move, ask what it stopped guarding or what it left loose.` });
  const ahead = count(row => capped(row.bestCp) >= 300);
  if (ahead >= 2) found.push({ k: ahead, text: `${share(ahead)} costly moves came when you were already clearly ahead. Why it happens: a won position feels safe, so the checks get shorter. Habit: when you are winning, trade pieces and keep everything defended: the simplest win is the safest.` });
  const behind = count(row => capped(row.bestCp) <= -300);
  if (behind >= 2) found.push({ k: behind, text: `${share(behind)} costly moves came when you were already behind. Why it happens: a bad position makes every move feel urgent. Habit: when behind, look for moves that set Black problems, and avoid trades that bring Black’s win closer.` });
  const byPiece = {};
  for (const row of costly) if (row.move.piece !== 'p') byPiece[row.move.piece] = (byPiece[row.move.piece] ?? 0) + 1;
  const [piece, same] = Object.entries(byPiece).sort((a, b) => b[1] - a[1])[0] ?? [];
  if (same >= 2) found.push({ k: same, text: `${share(same)} costly moves were made with your ${pieceNames[piece]}. Habit: before you move your ${pieceNames[piece]}, ask whether Black can attack it on its new square, and what it stops guarding where it stood.` });
  const numbers = costly.map(row => Number(row.move.before.split(' ')[5])).sort((a, b) => a - b);
  if (numbers.some((x, i) => i && x - numbers[i - 1] <= 2)) found.push({ k: 1.5, text: 'Two costly moves came within a couple of moves of each other. Why it happens: after a setback it is tempting to fix things quickly. Habit: after a mistake, slow down for the next move, not up.' });
  return found.sort((a, b) => b.k - a.k).slice(0, 2).map(f => f.text);
}
const words = ['None', 'One', 'Two', 'Three', 'Four', 'Five', 'Six'];

// Whether Black's move before this White move was itself a mistake (the evaluation rose by 1.5 pawns or more
// for White) and this White move let much of that chance go.
function blackErred(rows, row) {
  const i = rows.indexOf(row);
  if (i < 1) return false;
  const gift = capped(row.bestCp) - capped(rows[i - 1].playedCp);
  return gift >= 150 && row.loss >= 150;
}

export async function gameSummary(moves, { startFen, takebacks = [], strategy = null, taught = [] } = {}) {
  const game = new Chess(startFen);
  for (const san of moves) game.move(san);
  const played = game.history({ verbose: true }).filter(move => move.color === 'w');
  const rows = [];
  for (const move of played) { const row = await judge(move); if (row) rows.push(row); }
  const accurate = rows.filter(row => row.loss < 50 && !row.mateMissed && !row.bigMiss && !row.slowMate).length;
  const weight = row => row.mateMissed ? 1000 : row.bigMiss || row.slowMate ? 150 : row.loss;
  const mistakes = rows.filter(row => row.mateMissed || row.bigMiss || row.slowMate || row.loss >= 150).sort((a, b) => weight(b) - weight(a));
  // Each costly move as a kind (missed a win, allowed one, a quieter error) and, where the engine line shows one, the
  // tactic behind it, so the review can speak in patterns rather than move numbers.
  const kinds = [];
  const found = [];
  for (const row of mistakes) {
    const { move, before, reply } = row;
    const best = before.steps[0].san;
    const bestLine = lineWithBoards(move.before, before.steps.map(step => step.san), 6);
    const replyLine = reply && lineWithBoards(move.after, reply.steps.map(step => step.san), 6);
    const entry = { phase: phaseOf(move), kind: null, motif: null };
    found.push(entry);
    if (row.mateMissed || row.slowMate) {
      kinds.push(entry.kind = 'mate');
      continue;
    }
    if (row.bigMiss) {
      kinds.push(entry.kind = 'missed');
      entry.motif = keyMotif(row.bigMiss)?.motif ?? (sacrifice(new Chess(move.before), row.bigMiss) ? 'combination' : null);
      continue;
    }
    if (replyLine && replyLine.settledGain >= 2) {
      kinds.push(entry.kind = 'allowed');
      entry.motif = keyMotif(replyLine)?.motif ?? null;
    } else if (bestLine.settledGain >= 2) {
      kinds.push(entry.kind = 'missed');
      const won = sacrifice(new Chess(move.before), bestLine);
      entry.motif = won ? 'combination' : keyMotif(bestLine)?.motif ?? null;
    } else {
      kinds.push(entry.kind = 'quiet');
      const first = new Chess(move.before).move(best);
      const point = await positionalPoint(move.before, first, before.steps.map(step => step.san));
      entry.motif = point?.kind ?? null;
    }
  }

  // Moves you took back: was the move really bad, or did a warning scare you off a good one?
  const retried = [];
  for (const entry of takebacks.slice(0, 12)) {
    let move;
    try { const board = new Chess(startFen); for (const san of entry.moves) board.move(san); if (board.turn() !== 'w') continue; move = board.move(entry.san); } catch { continue; }
    const row = await judge(move);
    if (!row) continue;
    const best = row.before.steps[0].san;
    if (row.mateMissed || row.loss >= 150) {
      const replyLine = row.reply && lineWithBoards(move.after, row.reply.steps.map(step => step.san), 6);
      const what = replyLine && replyLine.settledGain >= 2 ? consequence(replyLine, 'your ', move.after) : '';
      retried.push({ good: false, text: `${at(move)} would have cost about ${(row.loss / 100).toFixed(1)} pawns${what ? `: Black had ${row.reply.steps[0].san}, ${what}` : ''}. Taking it back was right; next time, look for that reply before you move.` });
    } else if (row.loss < 50) {
      retried.push({ good: true, text: `${at(move)} was a good move${best === move.san ? ' (the engine’s own choice)' : ''}: you did not need to take it back.` });
    }
  }

  // The review speaks in patterns, phases and named techniques, not a replay of the moves.
  const share = rows.length ? Math.round((accurate / rows.length) * 100) : 0;
  const parts = [overall(game, share, rows.length, takebacks.length)];
  const phases = ['opening', 'middlegame', 'endgame'].map(phase => {
    const inPhase = rows.filter(row => phaseOf(row.move) === phase);
    if (!inPhase.length) return null;
    const good = inPhase.filter(row => row.loss < 50 && !row.mateMissed && !row.bigMiss && !row.slowMate).length;
    const errors = found.filter(entry => entry.phase === phase);
    const verdict = good / inPhase.length >= 0.8 && !errors.length ? 'steady: you kept to good moves'
      : errors.length ? `${errors.length === 1 ? 'one costly decision' : `${errors.length} costly decisions`}, ${describeKinds(errors)}`
      : 'mixed: no single big error, but several small inaccuracies';
    return `• ${phase[0].toUpperCase() + phase.slice(1)} (${good} of ${inPhase.length} moves at the engine’s level): ${verdict}.`;
  }).filter(Boolean);
  if (phases.length) parts.push(`How the game went:\n${phases.join('\n')}`);
  // How the game followed its strategy, when it had one.
  const followed = strategy ? planReview(moves, strategy, startFen) : '';
  if (followed) parts.push(followed);
  // The middlegame lessons the tutor gave, and which of your sound moves carried them out.
  const losses = new Map(rows.map(row => [row.move.before, row.loss]));
  const lessons = middlegameReview(moves, taught, startFen, move => (losses.get(move.before) ?? 0) < 50);
  if (lessons) parts.push(lessons);
  // Links between the costly moves: what they had in common, each checked against the game and the engine.
  const links = patterns(game.history({ verbose: true }), rows);
  if (links.length) parts.push(`What your costly moves had in common:\n${links.map(line => `• ${line}`).join('\n')}`);
  // The tactics that decided the costly moments, each named and explained once.
  const motifs = [...new Set(found.map(entry => entry.motif).filter(motif => motif && techniques[motif]))];
  if (motifs.length) parts.push(`Themes from this game:\n${motifs.slice(0, 3).map(motif => `• ${techniques[motif]}`).join('\n')}`);
  else if (!found.length) parts.push('No move cost you a clear amount: well played.');
  // Takebacks as a habit, not a list.
  const bad = retried.filter(entry => !entry.good).length, good = retried.filter(entry => entry.good).length;
  if (bad || good) parts.push(`Takebacks: ${[bad ? `${bad === 1 ? 'one move you took back was' : `${bad} moves you took back were`} a real mistake, so taking ${bad === 1 ? 'it' : 'them'} back was right` : '', good ? `${good === 1 ? 'one was' : `${good} were`} actually fine, so trust your counting more` : ''].filter(Boolean).join('; ')}.`);
  // What to practise: named methods from chess teaching, each with what it is and why it fits this game.
  const habits = [];
  if (kinds.includes('missed') || kinds.includes('mate')) habits.push('Checks, captures, threats: before each move, list every check, capture and threat you have, in that order, including ones that give up material first. Why: in this game a winning forcing move (a check, capture or threat, which Black has to answer before doing anything else) was on the board and went unplayed, and forcing moves are where games are decided.');
  if (kinds.includes('allowed') || bad) habits.push('Blumenfeld’s rule (from the Soviet master Benjamin Blumenfeld): once you have decided on a move, look at the board once more with fresh eyes, as a beginner would, for the simple checks and captures it allows Black. Why: your costly moves here were answered by a capture or check you could have seen in that last look.');
  if (good) habits.push('Count before you retreat: when a piece is attacked, count its attackers and defenders. Why: a defended piece is often safe, and retreating without need loses time.');
  if (kinds.includes('quiet')) habits.push('Kotov’s candidate moves (from Alexander Kotov’s “Think Like a Grandmaster”): in a quiet position, name two or three candidate moves first, then compare them, instead of playing the first idea. Why: your quieter errors had a better plan next to them, such as a pawn break or trading off Black’s best piece.');
  if (kinds.includes('mate')) habits.push('Forcing the king: near a mate, check each candidate check against every square the king can escape to. Why: a forced mate was there and a slower move was played.');
  if (!habits.length && share >= 80) habits.push('Keep doing what worked: you checked Black’s replies and your moves held up. Next, try a stronger opponent to find the limits.');
  if (habits.length) parts.push(`What to practise:\n${habits.map(line => `• ${line}`).join('\n')}`);
  return { explanation: parts.join('\n\n'), mistakes: rows.filter(row => mistakes.slice(0, 3).includes(row)).map(row => ({ move: at(row.move), loss: row.loss, best: row.before.steps[0].san })), accuracy: share };
}
