// Turn commentary built from the analysis layer: after Black replies, say what matters most, in up to three
// sentences, without a model call. Selection follows a coach's checklist: check or a mate threat first, then a
// mistake by Black that can be punished, then Black's threat, then a mistake in your own move, then a piece of
// yours that can be taken, then a good idea in your move, and only when nothing else applies, a plan.
import { Chess } from 'chess.js';
import { analyse, scoreValue } from './engine.mjs';
import { captureGain, keyMotif, lineMotifs, material, values, moveEffects, moveMotifs, pieceNames, pinnedBy, piecesEnPrise, planFeatures, threatsBy, withTurn } from './analysis.mjs';
import { positionalPoint, weakPawns } from './positional.mjs';
import { planOff, strategyChoice, strategyName, waitText } from './strategy.mjs';

export const list = items => items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : items[0] ?? '';
export const named = (board, square, owner) => { const piece = board.get(square); return piece ? `${owner}${pieceNames[piece.type]} on ${square}` : square; };
const article = type => (type === 'p' ? 'a pawn' : `a ${pieceNames[type]}`);
// Piece values in points, the scale the tutor teaches: pawn 1, knight 3, bishop 3, rook 5, queen 9.
export const points = { p: 1, n: 3, b: 3, r: 5, q: 9 };
const worthOf = type => `worth ${points[type]}`;
const pointWord = n => `${n} ${n === 1 ? 'point' : 'points'}`;
// When the winner of a piece gives a pawn back, say who gets it, so "your knight for a pawn" cannot be misread.
const pawnBack = (loserOwner, worth, gain) => Math.round(worth - gain) === 1 && worth < 9 ? (loserOwner === 'your ' ? ' (you get a pawn back)' : ' (Black gets a pawn back)') : '';

// What a line nets for the side that starts it, named by the pieces that change hands in its first four plies:
// "a knight", "the exchange", "a bishop for a pawn". Falls back to a count of pawns when nothing clearer fits.
export function materialPhrase(line, plies = 4) {
  if (line.settledGain === Infinity) return 'a forced mate';
  const window = line.plies.slice(0, plies);
  const won = window.filter(ply => ply.color === line.side && ply.captured).map(ply => ply.captured);
  const lost = window.filter(ply => ply.color !== line.side && ply.captured).map(ply => ply.captured);
  for (const type of [...won]) { const i = lost.indexOf(type); if (i >= 0) { lost.splice(i, 1); won.splice(won.indexOf(type), 1); } }
  // Only name pieces when they account for the whole gain; otherwise the line's later moves change the picture.
  const worth = { p: 1, n: 3, b: 3, r: 5, q: 9 };
  const net = won.reduce((sum, type) => sum + worth[type], 0) - lost.reduce((sum, type) => sum + worth[type], 0);
  if (Math.abs(net - line.settledGain) > 0.5) return line.settledGain >= 2 ? `material worth about ${Math.round(line.settledGain)} pawns` : 'a pawn';
  if (won.length === 1 && won[0] === 'r' && lost.length === 1 && ['n', 'b'].includes(lost[0])) return 'the exchange (a rook, worth 5, for a minor piece, worth 3)';
  if (won.length === 1 && !lost.length && won[0] !== 'p') return article(won[0]);
  if (won.length === 1 && lost.length === 1) return `${article(won[0])} (${worthOf(won[0])}) for ${article(lost[0])} (${worthOf(lost[0])})`;
  const gain = line.settledGain;
  return gain >= 2 ? `material worth about ${Math.round(gain)} pawns` : 'a pawn';
}

// What a line wins for the side that starts it, as a short phrase about the loser's pieces.
export function consequence(line, loserOwner, start) {
  if (line.settledGain === Infinity) return 'with a forced mate';
  const key = keyMotif(line);
  const opening = line.plies[0];
  // A first-move capture of a piece standing there now is the point, even if the rest of the line gives some back.
  // But only when the piece is really lost: a capture that is answered by a recapture is a trade, not a win.
  const lostWorth = { n: 3, b: 3, r: 5, q: 9 }[opening?.captured];
  // A defended piece is never described as simply taken: readers assume it is free.
  const recapturable = opening?.captured && line.plies[1]?.to === opening.to && line.plies[1]?.captured;
  const defended = opening?.captured && new Chess(lineBoard(line, 1)).moves({ verbose: true }).some(move => move.to === opening.to && move.captured);
  if (opening?.captured && !defended && !recapturable && opening.color === line.side && new Chess(start).get(opening.to)?.type === opening.captured && lostWorth && line.settledGain >= lostWorth - 1) {
    return `taking ${loserOwner}${pieceNames[opening.captured]} on ${opening.to}${pawnBack(loserOwner, lostWorth, line.settledGain)}`;
  }
  // A defended piece that is still lost: name the capture, not a fork it happens to make, and say why the defence
  // fails: the piece is pinned to its king, or it has more attackers than defenders.
  if (opening?.captured && (defended || recapturable) && opening.color === line.side && new Chess(start).get(opening.to)?.type === opening.captured && lostWorth && line.settledGain >= lostWorth - 1) {
    return `taking ${loserOwner}${pieceNames[opening.captured]} on ${opening.to}${whyLost(start, opening.to, loserOwner) || cheaperTaker(line, loserOwner)}`;
  }
  // Taken by something cheaper and taken back: the piece is still what goes, even when the rest of the line wins
  // some of it back. "Winning a pawn" would hide that a pawn takes a knight.
  if (opening?.captured && recapturable && opening.color === line.side && new Chess(start).get(opening.to)?.type === opening.captured && line.settledGain >= 1 && cheaperTaker(line, loserOwner)) {
    return `taking ${loserOwner}${pieceNames[opening.captured]} on ${opening.to}${cheaperTaker(line, loserOwner)}`;
  }
  if (key?.motif === 'fork' && key.ply === 0 && line.settledGain >= 1) {
    const after = new Chess(lineBoard(line, 1));
    return `forking ${list(key.targets.map(square => named(after, square, loserOwner)))}`;
  }
  if (line.settledGain < 1) return '';
  // A pawn taken on the first move and kept: name it, so the player knows which pawn to look after.
  if (opening?.captured === 'p' && opening.color === line.side && new Chess(start).get(opening.to)?.type === 'p' && line.settledGain < 2) {
    return `winning ${loserOwner}pawn on ${opening.to}${whyLost(start, opening.to, loserOwner)}`;
  }
  // Name the captured piece only if it stands there now and the line really nets it, not a piece traded off
  // or one that only arrives on that square later in the line.
  const capture = line.plies.find(ply => ply.color === line.side && ply.captured);
  const standing = capture && new Chess(start).get(capture.to);
  const worth = { p: 1, n: 3, b: 3, r: 5, q: 9 }[capture?.captured];
  // The line may give something back for it: a pawn, or for a rook a minor piece (the exchange).
  const captureDefended = capture && new Chess(lineBoard(line, line.plies.indexOf(capture) + 1)).moves({ verbose: true }).some(move => move.to === capture.to && move.captured);
  if (capture && !captureDefended && standing?.type === capture.captured && line.settledGain >= worth - (capture.captured === 'r' ? 2 : 1)) {
    const back = worth - Math.round(line.settledGain);
    if (back === 2 && capture.captured === 'r') return `winning the exchange: ${loserOwner}rook on ${capture.to} (worth 5) for a minor piece (worth 3)`;
    return `winning ${loserOwner}${pieceNames[capture.captured]} on ${capture.to}${pawnBack(loserOwner, worth, line.settledGain)}`;
  }
  // Pieces captured later in the line may only get there during it, so keep the description general.
  return line.settledGain >= 2 ? 'winning material' : 'winning a pawn';
}
// ": even if you take back, you get a pawn (worth 1) for your knight (worth 3)". Empty unless the taker is worth less.
function cheaperTaker(line, owner) {
  const move = line.plies[0], taker = new Chess(lineBoard(line, 1)).get(move.to)?.type;
  // A pawn that takes and promotes: the trade is the pawn for the piece, whatever it becomes. Say who can take back,
  // since a check can leave only the king able to.
  const promotion = move.promotion ?? move.san?.match(/=([QRBN])/)?.[1]?.toLowerCase();
  if (promotion && move.captured) {
    const board = new Chess(lineBoard(line, 1));
    const backs = board.moves({ verbose: true }).filter(m => m.to === move.to && m.captured);
    const [you, wins, its] = owner === 'your ' ? ['you', 'Black has won', 'your'] : ['Black', 'you have won', 'Black’s'];
    const king = board.board().flat().find(p => p?.type === 'k' && p.color === board.turn())?.square;
    const checkSq = king && board.attackers(king, board.turn() === 'w' ? 'b' : 'w').find(sq => sq !== move.to);
    // A check from another piece is a discovered one: name it, since the pawn itself does not give it.
    const checker = checkSq ? `${board.turn() === 'w' ? 'Black’s' : 'your'} ${pieceNames[board.get(checkSq).type]} on ${checkSq}` : '';
    const onlyKing = backs.length && backs.every(m => m.piece === 'k') && board.isCheck() ? ` (only with the king: it is in check)` : '';
    return `: the pawn becomes ${article(promotion)} there${board.isCheck() ? ` with check${checker ? ` from ${checker}` : ''}` : ''}, and even if ${you} take it back${onlyKing}, ${wins} ${its} ${pieceNames[move.captured]} for a pawn`;
  }
  if (!taker || taker === 'k' || points[taker] >= points[move.captured]) return '';
  const [you, get, its] = owner === 'your ' ? ['you take', 'you get', 'your'] : ['Black takes', 'Black gets', 'the'];
  return `: even if ${you} back, ${get} only ${article(taker)} (${worthOf(taker)}) for ${its} ${pieceNames[move.captured]} (${worthOf(move.captured)})`;
}

// Why your last move lets Black's `reply` win something that was safe before it: the moved piece stopped guarding it,
// stands in the way of the piece that did, or opened a line for Black. '' when your move did not cause it.
export function guardLost(white, reply) {
  if (!reply?.captured || reply.to === white.to || reply.flags?.includes('e')) return '';
  const before = new Chess(white.before), after = new Chess(white.after), sq = reply.to;
  if (before.get(sq)?.color !== 'w' || captureGain(white.before, sq, 'b') > 0 || captureGain(white.after, sq, 'b') <= 0) return '';
  const target = `your ${pieceNames[after.get(sq).type]} on ${sq}`, moved = pieceNames[white.piece];
  const now = after.attackers(sq, 'w');
  const gone = before.attackers(sq, 'w').filter(g => !now.includes(g) && !(g === white.from && now.includes(white.to)));
  if (gone.includes(white.from)) return `your ${moved} on ${white.from} was guarding ${target}, and from ${white.to} it no longer does.`;
  const blocked = gone.find(g => after.get(g)?.color === 'w');
  if (blocked) { const guard = pieceNames[after.get(blocked).type]; return `your ${moved} on ${white.to} now stands between your ${guard} on ${blocked} and ${target}, so the ${guard} no longer guards it.`; }
  const opened = after.attackers(sq, 'b').find(g => !before.attackers(sq, 'b').includes(g));
  return opened ? `your ${moved} left ${white.from}, which opened the line from Black’s ${pieceNames[after.get(opened).type]} on ${opened} to ${target}.` : '';
}
const times = n => n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`;
// Why a defended piece can still be won: ": it is pinned to your king by Black’s rook on e8, and it is attacked twice
// and defended once". Empty when neither a pin nor the count explains it.
export function whyLost(fen, square, owner) {
  const board = new Chess(fen);
  const piece = board.get(square);
  if (!piece) return '';
  const enemy = piece.color === 'w' ? 'b' : 'w', enemyOwner = owner === 'your ' ? 'Black’s ' : 'your ';
  const pin = pinnedBy(fen, square);
  const [attackers, defenders] = [board.attackers(square, enemy).length, board.attackers(square, piece.color).length];
  const count = attackers > defenders ? `it is attacked ${times(attackers)} and ${defenders ? `defended ${times(defenders)}` : 'not defended'}` : '';
  if (pin) return `: it is pinned to ${owner}king by ${enemyOwner}${pieceNames[board.get(pin).type]} on ${pin}${count ? `, and ${count}` : ', so it cannot move away'}`;
  return count ? `: ${count}` : '';
}
// "is undefended" when nothing of its side guards the square; "can be taken for free" when a guard exists but
// cannot legally recapture (it is pinned, or it is the king and the square is covered).
export function looseWord(board, square) {
  const piece = board.get(square);
  return piece && board.attackers(square, piece.color).length ? 'can be taken for free' : 'is undefended';
}
export function lineBoard(line, plies) { return line.boards?.[plies - 1]; }

// Like lineMotifs, but also keeps the position after each ply so phrases can name the pieces there.
export function lineWithBoards(fen, sans, window = 4) {
  const line = lineMotifs(fen, sans, { window });
  const board = new Chess(fen);
  line.boards = [];
  for (const ply of line.plies) { board.move(ply.san); line.boards.push(board.fen()); }
  return line;
}

// The nudge for a chance to punish Black's mistake. It says what can be won and, where it helps, the idea or the
// piece to look at, but not the move itself.
function opportunity(fen, line) {
  if (line.settledGain === Infinity) return line.plies.length === 1 ? 'There is a mate in one.' : 'You have a forced mate.';
  const board = new Chess(fen);
  const first = line.plies[0];
  const key = keyMotif(line);
  // The most valuable black piece the line captures that stands on its square now: what the idea wins.
  // Only an immediate capture that the line's net gain covers counts: deeper searches often change later moves.
  const worth = { n: 3, b: 3, r: 5, q: 9 };
  const won = line.plies.slice(0, 1).filter(ply => ply.color === line.side && ply.captured && ply.captured !== 'p' && board.get(ply.to)?.type === ply.captured && board.get(ply.to)?.color === 'b'
    && line.settledGain >= worth[ply.captured] - 1)
    .sort((x, y) => ({ n: 3, b: 3, r: 5, q: 9 }[y.captured] - { n: 3, b: 3, r: 5, q: 9 }[x.captured]))[0];
  const target = won && `Black’s ${pieceNames[won.captured]} on ${won.to}`;
  // A loose piece taken on the first move is the point, even when the capture is also a fork: "look for a fork"
  // would send the player hunting for something cleverer than simply taking it.
  if (won && won === first && !board.attackers(won.to, 'b').length && key?.motif !== 'hanging piece') {
    const also = key?.ply === 0 && key.motif === 'fork' && key.targets?.length
      ? ` Taking it also attacks ${list(key.targets.filter(sq => sq !== won.to).map(sq => named(new Chess(lineBoard(line, 1)), sq, 'Black’s ')))}.` : '';
    const named0 = key?.ply === 0 && key.motif !== 'fork' && { skewer: 'a skewer', pin: 'a pin', 'discovered attack': 'a discovered attack', 'discovered check': 'a discovered check' }[key.motif];
    return `${target} ${looseWord(board, won.to)}: take it.${also.includes(' on ') ? also : named0 ? ` Taking it is also ${named0}. ${definitions[key.motif]}` : ''}`;
  }
  if (first?.captured && key?.motif === 'hanging piece' && key.ply === 0) return `Black’s ${pieceNames[key.captured]} on ${key.square} ${looseWord(board, key.square)}.`;
  // A combination: the line gives material away first and wins more later. Saying only what is won at the end
  // ("you can win the bishop") hides the sacrifice that makes it work.
  const combo = combination(board, line);
  if (combo) return combo;
  const idea = key?.ply === 0 ? { fork: 'a fork', skewer: 'a skewer', pin: 'a pin', 'discovered attack': 'a discovered attack', 'discovered check': 'a discovered check', 'removes defender': 'removing a defender' }[key.motif] : null;
  // A tactic on the first move that wins something later: name the idea and the piece it wins, from the
  // line's net gain rather than a particular later capture.
  const define = idea ? ` ${definitions[key.motif]}` : '';
  if (idea && target) return `Look for ${idea} that wins ${target}.${define}`;
  if (idea && line.settledGain >= 2) return `Look for ${idea}: it wins ${materialPhrase(line)}.${define}`;
  if (target && line.settledGain >= 2) {
    // Say what attacks it and why it cannot be saved, so the player sees the capture on the board.
    const mover = board.get(first.from);
    const reason = whyLost(fen, won.to, 'Black’s ').replace(/^: it/, ', and it');
    return `You can win ${target}: your ${pieceNames[mover.type]} on ${first.from} attacks it${reason}.`;
  }
  if (key?.ply === 0 && (key.motif === 'promotion' || key.motif === 'advanced pawn')) return 'Your pawn can run for promotion.';
  if (key?.ply === 0 && key.motif === 'mate threat') return 'You can threaten mate.';
  // Otherwise point at the piece that makes the strong move, and whether it checks.
  const mover = board.get(first.from);
  // When the strong move also rescues a piece of yours that is in danger, say so: that is often its point.
  const rescued = piecesEnPrise(fen, 'w').find(entry => entry.square !== first.from && captureGain(first.after, entry.square, 'b') <= 0);
  const rescue = rescued ? `: it also ends the attack on your ${pinnedBy(fen, rescued.square) ? 'pinned ' : ''}${pieceNames[rescued.type]} on ${rescued.square}` : '';
  return `Your ${pieceNames[mover.type]} on ${first.from} has a strong move${first.san.includes('+') ? ', with check' : ''}${rescue}.`;
}

// A line that first gives away at least two points of material and still comes out ahead. Returns the most
// valuable piece it then wins that stands on its square now (or null), or false when the line is no sacrifice.
// The balance is read only after the side's own moves: halfway through an exchange (Black has taken, you are
// about to take back) nothing has been given up yet.
export function sacrifice(board, line) {
  if (!(line.settledGain >= 2) || line.settledGain === Infinity) return false;
  let balance = 0, low = 0, lowAt = -1;
  line.plies.forEach((ply, i) => {
    if (ply.captured) balance += (ply.color === line.side ? 1 : -1) * points[ply.captured];
    if (ply.color === line.side && i < line.plies.length - 1 && balance < low) { low = balance; lowAt = i; }
  });
  if (low > -2) return false;
  return line.plies.slice(lowAt + 1).filter(ply => ply.color === line.side && ply.captured && ply.captured !== 'p'
    && board.get(ply.to)?.type === ply.captured && board.get(ply.to)?.color !== line.side).sort((x, y) => points[y.captured] - points[x.captured])[0] ?? null;
}
// What each tactic is, in one sentence, for a player meeting the word for the first time.
export const definitions = {
  fork: 'A fork is one piece attacking two at once: Black can save only one of them.',
  skewer: 'A skewer is an attack on a valuable piece that must move away, leaving the piece behind it to be taken.',
  pin: 'A pin is an attack on a piece that cannot move without exposing a more valuable piece behind it.',
  'discovered attack': 'In a discovered attack one piece moves out of the way and uncovers an attack by the piece behind it: two threats in one move.',
  'discovered check': 'In a discovered check one piece moves out of the way and uncovers a check by the piece behind it, so Black must answer the check first.',
  'removes defender': 'Removing a defender means taking or chasing away the piece that guards another, so that one can be won.',
};
// The tactic that finishes a line, as words: "a discovered check".
export const motifNames = { fork: 'a fork', skewer: 'a skewer', pin: 'a pin', 'discovered attack': 'a discovered attack', 'discovered check': 'a discovered check', 'removes defender': 'removing a defender', 'trapped piece': 'a trapped piece' };
export function combinationText(board, line) {
  const won = sacrifice(board, line);
  if (won === false) return null;
  const key = keyMotif(line), motif = key && motifNames[key.motif];
  const wins = won ? `wins Black’s ${pieceNames[won.captured]} on ${won.to}` : 'wins more back';
  return `There is a combination: it starts by giving up material, then ${motif ? `${motif} ` : ''}${wins}.`;
}
function combination(board, line) {
  const text = combinationText(board, line);
  return text && `${text.replace(/\.$/, '')}: you come out about ${pointWord(Math.round(line.settledGain))} ahead.`;
}

// One sentence on what to do in a quiet position, from slower-changing features.
export function plan(fen) {
  const board = new Chess(fen);
  const features = planFeatures(fen, 'w');
  const moveNumber = Number(fen.split(' ')[5]);
  if (moveNumber <= 14 && features.undeveloped.length >= 2) {
    return `Your ${list(features.undeveloped.map(square => `${pieceNames[board.get(square).type]} on ${square}`))} ${features.undeveloped.length > 1 ? 'are' : 'is'} still at home: give ${features.undeveloped.length > 1 ? 'one of them' : 'it'} a job.`;
  }
  // In an endgame the king and passed pawns matter more than castling or open files.
  const pieces = board.board().flat().filter(piece => piece && !['p', 'k'].includes(piece.type));
  const endgame = !pieces.some(piece => piece.type === 'q') && pieces.length <= 6 || pieces.length <= 4;
  if (endgame) {
    if (features.passed.length) return `Your passed pawn on ${features.passed.sort((a, b) => b[1] - a[1])[0]} is your trump: support its advance.`;
    return 'In the endgame your king is a fighting piece: bring it toward the centre.';
  }
  if (!features.castled && (features.canCastle.k || features.canCastle.q) && moveNumber <= 25) {
    // Only suggest castling now when it is legal now; otherwise the pieces in the way come first.
    const canNow = board.turn() === 'w' && board.moves().some(move => move.startsWith('O-O'));
    return canNow ? 'Your king is still in the centre: castling would make it safer and bring a rook into play.'
      : 'Your king is still in the centre: clear the pieces between it and a rook so you can castle.';
  }
  const rooks = board.board().flat().filter(piece => piece?.type === 'r' && piece.color === 'w').map(piece => piece.square[0]);
  const file = features.openFiles.find(f => !rooks.includes(f)) ?? features.halfOpenFiles.find(f => !rooks.includes(f));
  if (!file) return null;
  const kindOf = f => features.openFiles.includes(f) ? 'open' : 'half-open';
  // A rook already on an open or half-open file has its scope: say so, and why the other file is still worth having.
  const placed = board.board().flat().find(piece => piece?.type === 'r' && piece.color === 'w'
    && (features.openFiles.includes(piece.square[0]) || features.halfOpenFiles.includes(piece.square[0])));
  if (placed) {
    const king = board.board().flat().find(piece => piece?.type === 'k' && piece.color === 'b')?.square;
    const atKing = king && Math.abs(king.charCodeAt(0) - file.charCodeAt(0)) <= 1;
    const idle = board.board().flat().find(piece => piece?.type === 'r' && piece.color === 'w' && piece.square !== placed.square
      && !features.openFiles.includes(piece.square[0]) && !features.halfOpenFiles.includes(piece.square[0]));
    const already = `Your rook on ${placed.square} already uses the ${kindOf(placed.square[0])} ${placed.square[0]}-file.`;
    if (atKing) return `${already} The ${file}-file is ${kindOf(file)} too, and it leads at Black’s king on ${king}: a rook there would attack where Black is weakest.`;
    if (idle) return `${already} The ${file}-file is ${kindOf(file)} too: your rook on ${idle.square} would have more scope there.`;
    return null;
  }
  return `The ${file}-file is ${kindOf(file)}: a rook there would have more scope.`;
}

// The ways to answer an attack on one of your pieces, each with what it means, so a beginner can weigh them:
// retreat (is the square safe, what does the piece still do there, can Black chase it again), trade (what Black
// takes back with and what that changes), and whether defending helps. Null when there is nothing to compare.
const or = items => items.length > 1 ? `${items.slice(0, -1).join(', ')} or ${items.at(-1)}` : items[0] ?? '';
export function threatOptions(fen, threat) {
  const board = new Chess(fen);
  const victim = threat && !threat.mate && threat.captured ? board.get(threat.to) : null;
  // A pawn cannot retreat, so this walkthrough is for pieces.
  if (!victim || victim.color !== 'w' || ['k', 'p'].includes(victim.type) || pinnedBy(fen, threat.to)) return null;
  const name = pieceNames[victim.type], attacker = board.get(threat.from);
  const cheaper = attacker && points[attacker.type] < points[victim.type];
  const moves = board.moves({ square: threat.to, verbose: true });
  const retreats = [], trades = [];
  for (const m of moves) {
    const after = new Chess(m.after);
    if (!m.captured) {
      if (captureGain(m.after, m.to, 'b') > 0) continue;
      // What it still attacks there, and a pin through the attacked piece to a bigger one behind it.
      const notes = [];
      const hit = after.board().flat().filter(p => p?.color === 'b' && !['p', 'k'].includes(p.type) && after.attackers(p.square, 'w').includes(m.to))
        .sort((x, y) => points[y.type] - points[x.type])[0];
      if (hit) {
        const lifted = new Chess(m.after); lifted.remove(hit.square);
        const behind = lifted.board().flat().find(p => p?.color === 'b' && ['q', 'r', 'k'].includes(p.type) && p.square !== hit.square
          && lifted.attackers(p.square, 'w').includes(m.to) && !after.attackers(p.square, 'w').includes(m.to));
        const still = board.attackers(hit.square, 'w').includes(threat.to) ? 'still ' : '';
        notes.push(behind ? `${still}pins Black’s ${pieceNames[hit.type]} on ${hit.square} to the ${pieceNames[behind.type]} on ${behind.square}`
          : `${still}attacks Black’s ${pieceNames[hit.type]} on ${hit.square}`);
      }
      // A Black pawn that can attack the new square next move: the piece may have to move again.
      let chase = null;
      try {
        chase = new Chess(m.after).moves({ verbose: true }).find(b => b.piece === 'p' && !b.captured
          && new Chess(b.after).attackers(m.to, 'b').includes(b.to));
      } catch {}
      // The centre squares it covers from there: a piece in the centre does the most work.
      const centre = ['d4', 'e4', 'd5', 'e5'].filter(sq => sq !== m.to && after.attackers(sq, 'w').includes(m.to));
      retreats.push({ san: m.san, to: m.to, notes, chase: chase ? `…${chase.san}` : null, centre });
    } else {
      const net = points[m.captured] - captureGain(m.after, m.to, 'b');
      if (net < 0) continue;
      const replies = after.moves({ verbose: true }).filter(b => b.to === m.to && b.captured).map(b => {
        const created = weakPawns(new Chess(b.after), 'b').filter(w => !weakPawns(after, 'b').some(x => x.square === w.square && x.kind === w.kind));
        const weak = w => w.kind === 'doubled' ? `doubled ${w.square[0]}-pawns` : `an ${w.kind === 'isolated' ? 'isolated' : 'backward'} ${w.square[0]}-pawn`;
        const what = b.piece === 'p' ? (created.length ? `leaves Black with ${or([...new Set(created.map(weak))].slice(0, 2)).replace(' or ', ' and ')}` : 'keeps Black’s pawns healthy')
          : b.piece === 'q' ? 'brings Black’s queen out' : `brings Black’s ${pieceNames[b.piece]} to ${m.to}`;
        return `${b.san} (${what})`;
      });
      const bishops = board.board().flat().filter(p => p?.type === 'b' && p.color === 'w').length;
      const pair = victim.type === 'b' && m.captured === 'n' && bishops === 2 ? ' You give up your pair of bishops, which together cover both colours.' : '';
      trades.push({ san: m.san, to: m.to, net, captured: m.captured, replies, pair });
    }
  }
  if (retreats.length + trades.length < 2) return null;
  const squares = retreats.map(r => r.to);
  const choices = [
    retreats.length ? (squares.length > 1 && trades.length ? `retreat it (to ${or(squares)})` : `retreat it to ${or(squares)}`) : '',
    ...trades.map(t => `${t.net > 0 ? 'take' : 'trade it for'} Black’s ${pieceNames[t.captured]} on ${t.to}`),
  ].filter(Boolean);
  const defend = cheaper ? `defending will not help, because a ${pieceNames[attacker.type]} attacks it and your ${name} is worth more` : '';
  const retreatText = retreats.length ? `Retreat: ${retreats.map(r => `on ${r.to} your ${name} ${r.notes.length ? r.notes.join(' and ') : r.centre.length >= 2 ? `is safe and covers the centre squares ${list(r.centre)}` : r.centre.length ? `is safe but covers only ${r.centre[0]} in the centre` : 'is safe but far from the centre'}${r.chase ? `${r.notes.length ? ', but' : ', and'} ${r.chase} can chase it again` : ''}`).join('; ')}.` : '';
  const tradeText = trades.map(t => `${t.net > 0 ? 'Capture' : 'Trade'}: taking the ${pieceNames[t.captured]} on ${t.to} ${t.net > 0 ? `wins material` : `gives your ${name} for Black’s ${pieceNames[t.captured]}, ${points[victim.type]} ${points[victim.type] === 1 ? 'point' : 'points'} for ${points[t.captured]}`}.${t.replies.length ? ` Black takes back with ${t.replies.length > 1 ? `either ${t.replies.slice(0, -1).join(', ')} or ${t.replies.at(-1)}` : t.replies[0]}.` : ''}${t.pair}`).join(' ');
  return { choices, defend, retreats, trades, retreatText, tradeText,
    summary: `Your options: ${or(choices)}${defend ? `. Defending will not help: ${defend.replace('defending will not help, because ', '')}` : ''}.` };
}

// How to meet a threat on one of your pieces or pawns, from the engine's top moves, with the reason: the method the
// best answer uses (move it, exchange it, take the attacker, defend it), or that a stronger move makes defending
// unnecessary. A sentence that starts with a space, or '' when there is nothing useful to add.
export async function threatAnswer(fen, threat, now) {
  if (!threat || threat.mate || !threat.captured || !now?.variations?.length) return '';
  const board = new Chess(fen);
  const victim = board.get(threat.to);
  if (!victim || victim.color !== 'w') return '';
  const it = victim.type === 'p' ? `your pawn on ${threat.to}` : `your ${pieceNames[victim.type]} on ${threat.to}`;
  const by = m => m.piece === 'p' ? `your ${m.from[0]}-pawn` : `your ${pieceNames[m.piece]} on ${m.from}`;
  const moves = now.variations.filter(v => v.steps[0]).map(v => ({ cp: scoreValue(v.score), m: new Chess(fen).move(v.steps[0].san) }));
  const parries = m => m.from === threat.to || (m.captured && m.to === threat.from) || captureGain(m.after, threat.to, 'b') <= 0;
  const [best] = moves;
  if (!parries(best.m)) {
    const parry = moves.find(x => parries(x.m));
    if (!parry || best.cp - parry.cp >= 50) {
      const what = best.m.captured ? `can take Black’s ${pieceNames[best.m.captured]} on ${best.m.to}` : `has a stronger move${best.m.san.endsWith('+') ? ', with check' : ''}`;
      return ` You do not have to defend it: ${by(best.m)} ${what}. Why: when your own move hurts Black more than losing ${victim.type === 'p' ? 'a pawn' : 'that piece'} hurts you, play it first and let Black react.`;
    }
  }
  const pick = parries(best.m) ? best.m : moves.find(x => parries(x.m))?.m;
  if (!pick) return '';
  const after = new Chess(pick.after);
  if (pick.from === threat.to) {
    if (victim.type === 'p' && pick.captured) return ` The best answer exchanges ${it} first: it can take on ${pick.to}. Why: once it is traded, Black’s capture never happens, so you lose nothing.`;
    if (victim.type === 'p') return ` The best answer pushes ${it} out of reach. Why: a pawn that has moved on cannot be taken there.`;
    return ` The best answer moves ${it} to a square where it is safe. Why: a piece that is not there cannot be taken.`;
  }
  if (pick.captured && pick.to === threat.from) return ` The best answer takes the attacker on ${threat.from}. Why: with the attacker gone, the threat is gone too, and you did not spend a move only defending.`;
  if (after.attackers(threat.to, 'w').includes(pick.to)) {
    const [attackers, defenders] = [after.attackers(threat.to, 'b').length, after.attackers(threat.to, 'w').length];
    const why = pick.piece === 'p' ? 'a pawn is the cheapest defender, so any Black piece that takes there is lost for a pawn'
      : `now ${it.replace('your ', 'the ')} has ${defenders} ${defenders === 1 ? 'defender' : 'defenders'} against ${attackers} ${attackers === 1 ? 'attacker' : 'attackers'}, so every capture there can be answered`;
    return ` The best answer defends it again with ${by(pick)}. Why: ${why}.`;
  }
  const pin = pinnedBy(pick.after, threat.from);
  if (pin) return ` The best answer pins the attacker on ${threat.from} to Black’s king, so it cannot take. Why: a piece pinned to its king is not allowed to move off the line.`;
  if (pick.captured) {
    const variation = now.variations.find(v => v.steps[0]?.san === pick.san);
    const point = await positionalPoint(fen, pick, variation?.steps.map(step => step.san) ?? []);
    return ` You do not have to defend it directly: ${by(pick)} can take Black’s ${pieceNames[pick.captured]} on ${pick.to} first${point ? `, which ${point.reason}` : ''}. Why: that gives Black a bigger problem than your ${victim.type === 'p' ? 'pawn' : pieceNames[victim.type]}, so taking it no longer pays.`;
  }
  const idea = purpose(fen, pick);
  if (/which could attack/.test(idea)) return ` The best answer is a counter-attack: ${idea}. Why: Black has to look after that piece first, and then taking ${it} no longer pays.`;
  return ` The best answer is a move by ${idea}. Why: after it, taking ${it} no longer wins anything for Black. Press Show the move to see it.`;
}

// What a quiet move prepares, read from the engine's line: the same piece moving on (it is on its way somewhere), or
// another piece or pawn using the square or the line it opened. "heads for f4, where it attacks Black’s pawn on e6";
// "makes room for your c-pawn to come to c3, where it supports your pawn on d4". '' when the line shows neither.
export function lineReason(fen, sans) {
  const game = new Chess(fen);
  let first;
  try { first = game.move(sans[0]); } catch { return ''; }
  const later = [];
  for (const san of sans.slice(1, 6)) { try { later.push(game.move(san)); } catch { break; } }
  // A move that answers a check is forced, so it says nothing about what the first move was for.
  const own = later.filter(m => m.color === first.color).slice(0, 2).filter(m => !new Chess(m.before).isCheck());
  const does = m => {
    const there = new Chess(m.after);
    const hits = there.board().flat().filter(p => p && p.color !== m.color && p.type !== 'k' && there.attackers(p.square, m.color).includes(m.to))
      .sort((x, y) => points[y.type] - points[x.type]);
    const backs = there.board().flat().filter(p => p?.color === m.color && p.type !== 'k' && p.square !== m.to && there.attackers(p.square, m.color).includes(m.to)
      && (p.type !== 'p' || Math.abs(p.square.charCodeAt(0) - m.to.charCodeAt(0)) === 1));
    if (hits.length && (hits[0].type !== 'p' || m.piece !== 'p')) return `, where it attacks ${named(there, hits[0].square, 'Black’s ')}`;
    if (backs.length) return `, where it supports ${list(backs.slice(0, 2).map(p => `your ${pieceNames[p.type]} on ${p.square}`))}`;
    return '';
  };
  // A square it could have reached at once is not where it was heading.
  const direct = new Chess(fen).moves({ verbose: true }).filter(m => m.from === first.from).map(m => m.to);
  const onward = own.find(m => m.from === first.to && m.to !== first.from && !direct.includes(m.to));
  if (onward) return `heads for ${onward.to}${does(onward)}`;
  // A move through the vacated square, or onto it.
  const path = (m) => {
    const [f1, r1, f2, r2] = [m.from.charCodeAt(0), Number(m.from[1]), m.to.charCodeAt(0), Number(m.to[1])];
    const squares = [];
    if (m.piece === 'n') return [m.to];
    const df = Math.sign(f2 - f1), dr = Math.sign(r2 - r1);
    for (let f = f1 + df, r = r1 + dr; ; f += df, r += dr) { squares.push(String.fromCharCode(f) + r); if (f === f2 && r === r2) break; }
    return squares;
  };
  // The moved piece cannot make room for itself, wherever it goes next.
  let self = first.to;
  const itself = new Set(later.filter(m => m.color === first.color && m.from === self && (self = m.to)));
  const freed = own.find(m => !itself.has(m) && path(m).includes(first.from));
  if (freed) {
    // Name the piece where it stands now, not where the line has moved it by then.
    let origin = freed.from;
    for (const m of later.slice(0, later.indexOf(freed)).reverse()) if (m.color === freed.color && m.to === origin) origin = m.from;
    // The rook that castling itself moved stands in the corner now.
    if (/[kq]/.test(first.flags) && freed.piece === 'r' && !new Chess(fen).get(origin)) return `brings your rook on ${first.flags.includes('k') ? 'h' : 'a'}${first.from[1]} into play: it can come to ${freed.to}${does(freed)}`;
    return `makes room for your ${freed.piece === 'p' ? `${origin[0]}-pawn` : `${pieceNames[freed.piece]} on ${origin}`} to come to ${freed.to}${origin === freed.from ? '' : ` (via ${freed.from})`}${does(freed)}`;
  }
  return '';
}

// Plan advice for the turn comment, tied to the engine's own best move so it never points at a worse one.
// First the positional point of that move; then a general plan only when one of the engine's top moves (within
// half a pawn) carries it out; otherwise a neutral nudge.
// A threat that works by moving one piece out of a line (a discovered attack) is described by how it works: which
// piece uncovers which attack. Other moves of the same piece uncover the same line, so they are one idea, not
// several threats. When your king stands behind the target on that line, the target cannot step aside: say so.
const uncovers = threat => threat?.motifs?.find(m => m.motif === 'discovered attack' || m.motif === 'discovered check');
export const sameIdea = (a, b) => { const [x, y] = [uncovers(a), uncovers(b)]; return Boolean(x && y && !a.captured && !b.captured && a.from === b.from && x.by === y.by && x.target === y.target); };
function kingBehind(board, from, target) {
  const [df, dr] = [Math.sign(target.charCodeAt(0) - from.charCodeAt(0)), Math.sign(Number(target[1]) - Number(from[1]))];
  for (let f = target.charCodeAt(0) + df, r = Number(target[1]) + dr; f >= 97 && f <= 104 && r >= 1 && r <= 8; f += df, r += dr) {
    const piece = board.get(String.fromCharCode(f) + r);
    if (piece) return piece.type === 'k' && piece.color === 'w' ? String.fromCharCode(f) + r : null;
  }
  return null;
}
// Black's last move uncovered the attack that the threat carries out: say that, once, instead of the threat.
export function uncoveredLead(fen, last, threat) {
  if (!last || last.color !== 'b' || !threat || threat.mate) return null;
  const motif = moveMotifs(new Chess(last.before), last).find(m => m.motif === 'discovered attack' && m.target === threat.to);
  if (!motif) return null;
  const board = new Chess(fen), king = kingBehind(board, motif.by, motif.target);
  return `Black’s ${last.san} uncovers an attack by ${named(board, motif.by, 'Black’s ')} on ${named(board, motif.target, 'your ')}${king ? `, which your king on ${king} pins in place` : ''}`;
}
export function discoveredLead(fen, threat) {
  const motif = uncovers(threat);
  // A threat that captures, checks or forks is about that; an uncovered line is then a side effect.
  if (!motif || motif.motif !== 'discovered attack' || threat.captured || /[+#]$/.test(threat.move) || threat.motifs.some(m => m.motif === 'fork')) return null;
  const board = new Chess(fen);
  if (!board.get(threat.from) || !board.get(motif.by) || !board.get(motif.target)) return null;
  // Only when the uncovered target is what the threat wins (it may move along the line before it is taken).
  const taken = lineWithBoards(withTurn(fen, 'b'), threat.line).plies.find(ply => ply.color === 'b' && ply.captured);
  if (taken?.captured !== board.get(motif.target).type) return null;
  const king = kingBehind(board, motif.by, motif.target);
  const stuck = king ? `, and it cannot step aside, because your king on ${king} stands behind it on the same line` : '';
  return `Black threatens a discovered attack: if ${named(board, threat.from, 'Black’s ')} moves (${threat.move}, for example), ${named(board, motif.by, 'Black’s ')} attacks ${named(board, motif.target, 'your ')}${stuck}`;
}

// What a rook finds on a file: a queen or rook of yours in front of it to work with, and the first Black piece there.
function fileFacts(move) {
  const board = new Chess(move.after), file = move.to[0], pieces = [];
  for (let rank = Number(move.to[1]) + 1; rank <= 8; rank++) { const p = board.get(file + rank); if (p) pieces.push({ ...p, square: file + rank }); }
  const partner = pieces[0]?.color === 'w' && ['r', 'q'].includes(pieces[0].type) ? pieces.shift() : null;
  const target = pieces[0]?.color === 'b' ? pieces[0] : null;
  const where = `Here, your rook on ${move.from} can go to ${move.to}${partner ? `, behind your ${pieceNames[partner.type]} on ${partner.square}` : ''}`;
  if (target?.type === 'k' && !partner) return `${where}, with check to Black’s king on ${target.square}.`;
  if (target) return `${where}: ${partner ? 'together they press' : 'from there it presses'} on Black’s ${pieceNames[target.type]} on ${target.square}.`;
  return pieces.length ? '' : `${where}: ${partner ? 'together they control' : 'from there it controls'} the whole file.`;
}

// The general plan (plan() above) with the reason behind it and the good move that carries it out: the engine's
// best move if it does, otherwise another of its top moves within half a pawn. Null when no good move fits, since a
// plan the engine does not follow would mislead. Show the move (lib/hints.mjs) shows the same move.
export function generalPlan(fen, now) {
  const text = plan(fen);
  if (!text) return null;
  // Each general plan with the reason behind it, so the player learns why, not only what.
  const why = /still at home/.test(text) ? 'A piece at home takes no part in the fight: the side that develops first can act first.'
    : /castl/.test(text) ? 'A king in the centre is hit first when lines open; after castling it sits behind its pawns.'
    : /leads at Black’s king/.test(text) ? 'Every Black piece that has to guard the king is a piece that cannot do anything else.'
    : /-file is/.test(text) ? 'A rook needs open lines: behind its own pawns it does nothing.'
    : /passed pawn/.test(text) ? 'No Black pawn can stop it, so Black has to tie a piece to blocking it.'
    : /endgame your king/.test(text) ? 'With few pieces left there is little danger of mate, so the king can attack pawns and support your own.' : '';
  const top = scoreValue(now.variations[0].score);
  const good = now.variations.filter(v => v.steps[0] && scoreValue(v.score) >= top - 50).map(v => ({ line: v, move: new Chess(fen).move(v.steps[0].san) }));
  const fits = /castl/.test(text) ? m => m.flags.includes('k') || m.flags.includes('q') || (m.from[1] === '1' && ['n', 'b'].includes(m.piece))
    : /-file is/.test(text) ? m => m.piece === 'r' && m.to[0] === text.match(/The (\w)-file/)[1]
    : /still at home/.test(text) ? m => ['n', 'b'].includes(m.piece) && m.from[1] === '1'
    : /passed pawn/.test(text) ? m => m.piece === 'p' && planFeatures(fen, 'w').passed.includes(m.from)
    : /endgame your king/.test(text) ? m => m.piece === 'k' : () => false;
  const found = good.find(g => fits(g.move));
  const here = found && /-file is/.test(text) ? fileFacts(found.move) : '';
  return found ? { text: here ? `${text} ${here}` : text, why, move: found.move, line: found.line, loss: Math.max(0, top - scoreValue(found.line.score)), best: good[0].move.san } : null;
}

// With a game strategy (lib/strategy.mjs), its next move comes first when the engine rates it about as good as its
// best, unless the best move makes a threat: the hint (lib/hints.mjs) makes the same choice, so the two agree.
// `planWithMove` also gives the move the advice is about, so the lesson can check it against the hint's.
export const planNow = async (...args) => (await planWithMove(...args)).text;
async function planWithMove(fen, now, { strategy, evaluate, last, taughtKnown } = {}) {
  const best = now.variations[0];
  const first = new Chess(fen).move(best.steps[0].san);
  const point = !first.san.endsWith('+') ? await positionalPoint(fen, first, best.steps.map(step => step.san)) : null;
  const planned = strategy && point?.kind !== 'threat' ? await strategyChoice(fen, now, strategy, evaluate, { lastBlack: last?.black }) : null;
  if (planned?.choice) return { text: planned.choice.text, move: planned.choice.move.san };
  // The turn the plan stops fitting (the queens came off, its base pawn is gone), say so once, then coach the position.
  // When the browser keeps track of what was said (`taughtKnown`), lib/lesson.mjs says it at the first quiet moment.
  const off = strategy && !taughtKnown ? planOff(fen, strategy) : null;
  let wasOn = false;
  try { wasOn = Boolean(off && last?.white?.before) && !planOff(last.white.before, strategy); } catch {}
  const done = wasOn ? `Your ${strategyName(strategy)} plan has done its job: ${off}. From here, play the position.` : '';
  const wait = waitText(planned?.skipped);
  if (point) return { text: `${done ? `${done} ` : ''}${point.idea}${point.why ? ` Why: ${point.why}` : ''}${wait}`, move: first.san };
  const general = generalPlan(fen, now);
  if (general) return { text: `${done ? `${done} ` : ''}${general.text}${general.why ? ` Why: ${general.why}` : ''}${wait}`, move: general.move.san };
  return { text: quietScan(fen, now) + (wait ? `\n•${wait}` : '') + (done ? `\n• ${done}` : ''), move: null };
}

// What a king move does, from the board: it leaves a file Black's rooks or queen aim down, it makes room for a rook
// to reach a file where Black's heavy pieces stand, or it steps into the corner. Each with its reason.
// Black pawns one step from giving your king on `king` check: "…h2 would come with check".
function pawnChecks(board, king) {
  return board.board().flat().filter(p => p?.color === 'b' && p.type === 'p').filter(p => {
    const to = p.square[0] + (Number(p.square[1]) - 1);
    return Number(p.square[1]) > 2 && !board.get(to) && Math.abs(to.charCodeAt(0) - king.charCodeAt(0)) === 1 && Number(to[1]) - 1 === Number(king[1]);
  }).map(p => p.square);
}

function kingPurpose(board, move, piece) {
  const checking = pawnChecks(board, move.from);
  if (checking.length && !pawnChecks(board, move.to).length) {
    const sq = checking[0];
    return `${piece}, which could step out of reach of Black’s pawn on ${sq}. Why: …${sq[0]}${Number(sq[1]) - 1} would give check now, and a pawn that checks your king gains time while it comes closer to becoming a queen`;
  }
  const heavy = board.board().flat().filter(p => p?.color === 'b' && ['r', 'q'].includes(p.type));
  const queens = board.board().flat().some(p => p?.type === 'q');
  if (!queens && heavy.length <= 2) return `${piece}, which could step toward the centre. Why: with the queens gone there is little danger of mate, so the king can join the fight`;
  const aiming = file => heavy.filter(p => p.square[0] === file);
  const was = aiming(move.from[0]);
  if (was.length && !aiming(move.to[0]).length) {
    return `${piece}, which could step off the ${move.from[0]}-file. Why: Black’s ${list(was.map(p => `${pieceNames[p.type]} on ${p.square}`))} ${was.length > 1 ? 'aim' : 'aims'} down that file, and if it opens your king is hit at once`;
  }
  // A rook that can reach new squares once the king has moved: name the ones on files Black's heavy pieces use.
  const after = new Chess(withTurn(move.after, 'w'));
  const before = new Chess(withTurn(board.fen(), 'w'));
  for (const rook of board.board().flat().filter(p => p?.color === 'w' && p.type === 'r')) {
    const had = new Set(before.moves({ square: rook.square, verbose: true }).map(m => m.to));
    const gained = after.moves({ square: rook.square, verbose: true }).map(m => m.to).filter(sq => !had.has(sq));
    const contested = gained.filter(sq => aiming(sq[0]).length);
    if (contested.length) {
      const files = [...new Set(contested.map(sq => sq[0]))];
      const facing = files.flatMap(f => aiming(f));
      const same = facing.every(p => p.type === facing[0].type);
      const who = same && facing.length > 1 ? `${pieceNames[facing[0].type]}s on ${list(facing.map(p => p.square))}` : list(facing.map(p => `${pieceNames[p.type]} on ${p.square}`));
      const where = files.length > 1 ? `the ${list(files.map((f, i) => i < files.length - 1 ? `${f}-` : `${f}-files`))}` : `the ${files[0]}-file`;
      return `${piece}, which could make room for your rook on ${rook.square} to reach ${list(contested)}. Why: Black’s ${who} ${facing.length > 1 ? 'stand' : 'stands'} on ${where}, and a rook of yours there can stand up to ${facing.length > 1 ? 'them' : 'it'}`;
    }
  }
  if (['a1', 'b1', 'h1', 'g1'].includes(move.to) && Math.abs(move.to.charCodeAt(0) - 100.5) > Math.abs(move.from.charCodeAt(0) - 100.5)) {
    return `${piece}, which could step toward the corner. Why: further from the centre, where files open first, it is harder for Black’s pieces to reach`;
  }
  return `${piece}, which could step to ${move.to}`;
}

// What one good move would do for its piece, without naming the move: "which could attack Black’s knight on e5".
function purpose(fen, move) {
  const board = new Chess(fen), after = new Chess(move.after);
  if (move.flags.includes('k') || move.flags.includes('q')) return 'castling would tuck your king away and bring a rook toward the centre';
  const effects = moveEffects(fen, move);
  const piece = move.piece === 'p' ? `your ${move.from[0]}-pawn` : `your ${pieceNames[move.piece]} on ${move.from}`;
  if (move.captured) return `${piece}, which could take Black’s ${pieceNames[move.captured]} on ${move.to}`;
  if (effects.attacks.length) return `${piece}, which could attack ${named(after, effects.attacks[0].square, 'Black’s ')}`;
  if (effects.defends.length) return `${piece}, which could defend your ${pieceNames[effects.defends[0].type]} on ${effects.defends[0].square}`;
  if (move.piece === 'k') return kingPurpose(board, move, piece);
  if (move.piece === 'p') {
    if (planFeatures(fen, 'w').passed.includes(move.from)) return `your passed ${move.from[0]}-pawn, which could run toward promotion`;
    // A pawn move often takes a square away from a Black piece that wants it: say which.
    const covered = ['-1', '1'].map(step => String.fromCharCode(move.to.charCodeAt(0) + Number(step)) + (Number(move.to[1]) + 1)).filter(sq => /^[a-h][1-8]$/.test(sq));
    let blackMoves = [];
    try { blackMoves = new Chess(withTurn(fen, 'b')).moves({ verbose: true }); } catch {}
    const denied = blackMoves.find(m => covered.includes(m.to) && m.piece !== 'p' && m.piece !== 'k');
    if (denied) return `${piece}, which could keep Black’s ${pieceNames[denied.piece]} on ${denied.from} out of ${denied.to}`;
    const pieces = board.board().flat().filter(p => p && !['p', 'k'].includes(p.type));
    if (pieces.length <= 6 && !pieces.some(p => p.type === 'q')) return `${piece}, which could start its advance toward promotion`;
    return `${piece}, which could take more space`;
  }
  if (effects.to >= effects.from + 2) return `${piece}, which has ${effects.from} ${effects.from === 1 ? 'move' : 'moves'} now and could have ${effects.to}`;
  return `${piece}, which could find a better square`;
}

// A quiet position with no named idea: a short scan of the board instead of a general reminder. It says whether
// anything of yours is in danger, names the pieces behind the engine's good moves (within half a pawn) and what
// each could do, without giving the move away, and ends with the question to ask about each candidate.
// A Black pawn close to your king is worth a word even when nothing can be taken.
function pawnWarning(fen) {
  const board = new Chess(fen);
  const king = board.board().flat().find(p => p?.color === 'w' && p.type === 'k')?.square;
  const sq = king && pawnChecks(board, king)[0];
  return sq ? ` Keep an eye on Black’s pawn on ${sq}, though: …${sq[0]}${Number(sq[1]) - 1} would give check.` : '';
}

// A candidate square a Black pawn could hit next move: say so, and why that need not put you off.
// The engine already counts the reply (the candidate is within half a pawn of the best move).
function pawnKick(move) {
  if (move.piece === 'p' || move.piece === 'k') return '';
  const after = new Chess(move.after);
  const pawn = after.board().flat().find(p => {
    if (p?.color !== 'b' || p.type !== 'p') return false;
    const to = p.square[0] + (Number(p.square[1]) - 1);
    return !after.get(to) && Math.abs(to.charCodeAt(0) - move.to.charCodeAt(0)) === 1 && Number(to[1]) - 1 === Number(move.to[1]);
  });
  if (!pawn) return '';
  const to = pawn.square[0] + (Number(pawn.square[1]) - 1);
  // Only a push that keeps its pawn is worth a word: one you can simply take is no nuisance.
  const pushed = new Chess(withTurn(move.after, 'b'));
  try { pushed.move({ from: pawn.square, to }); } catch { return ''; }
  const hitters = pushed.attackers(to, 'w');
  if (hitters.some(sq => pushed.get(sq)?.type === 'p') || hitters.length > pushed.attackers(to, 'b').length) return '';
  const stuck = Number(to[1]) > 1 && after.get(to[0] + (Number(to[1]) - 1));
  return `. Black can hit it with …${to}, but that costs Black a move too${stuck ? `, and the pawn on ${to} can go no further` : ''}`;
}

function quietScan(fen, now) {
  const top = scoreValue(now.variations[0].score);
  const good = now.variations.filter(v => v.steps[0] && scoreValue(v.score) >= top - 50).map(v => new Chess(fen).move(v.steps[0].san));
  // One candidate for each piece, so the list compares different ideas.
  const seen = new Set();
  const candidates = good.filter(move => !seen.has(move.from) && seen.add(move.from)).slice(0, 3).map(move => purpose(fen, move) + pawnKick(move));
  const safe = !piecesEnPrise(fen, 'w').length;
  const second = now.variations[1];
  const clearlyBest = now.variations[0].score.type !== 'mate' && (!second || top - scoreValue(second.score) >= 100);
  return [
    `A quiet position: ${safe ? 'none of your pieces can be won right now, so you have time to improve one' : 'first check which of your pieces are attacked'}.${candidates.some(c => c.includes('out of reach')) ? '' : pawnWarning(fen)}`,
    // One candidate per line, so each piece and what it could do read together.
    candidates.length > 1 ? `• Candidates worth comparing:\n${candidates.map(c => `   – ${upper(c)}.`).join('\n')}`
      : `• ${clearlyBest ? 'One move is clearly better than the rest. ' : ''}Start with ${candidates[0]}.`,
    `• ${candidates.length > 1 ? 'For each candidate, ask' : 'Before you move, ask'}: what does it attack or defend from its new square, and what does it stop guarding?`,
  ].join('\n');
}

// How to meet a pin, fork, skewer or uncovered attack that is not (yet) a real threat: what it means, then what the
// engine's best move does about it, without naming the move.
// With a game strategy, `plan` names it: the move described is then the plan's move (the one Show the move gives),
// so the comment and the move shown never point at different moves.
function ideaAnswer(fen, idea, now, plan = null) {
  const step = now?.variations?.[0]?.steps?.[0];
  if (!step) return '';
  let m;
  try { m = new Chess(fen).move(step.san); } catch { return ''; }
  const board = new Chess(fen), after = new Chess(m.after);
  const by = m.piece === 'p' ? `your ${m.from[0]}-pawn` : `your ${pieceNames[m.piece]} on ${m.from}`;
  const answerLead = plan ? `Your ${plan} plan’s next move` : 'The best answer';
  const bestMove = plan ? `your ${plan} plan continues with a move by` : 'the best move is by';
  if (idea.motif === 'pin') {
    const pinner = idea.by ?? board.attackers(idea.pinned, 'b').find(sq => ['b', 'r', 'q'].includes(board.get(sq)?.type));
    const pinnerName = pinner ? `${pieceNames[board.get(pinner)?.type]} on ${pinner}` : 'pinning piece';
    const pinned = board.get(idea.pinned);
    const line = pinner && pinner[0] === idea.pinned[0] ? `${pinner[0]}-file` : pinner && pinner[1] === idea.pinned[1] ? `${pinner[1]}th rank` : 'diagonal';
    // A pawn pinned along its file can still step forward; what it loses is its captures, and so what it guards.
    const guarded = pinned?.type === 'p' && line.endsWith('file')
      ? [-1, 1].map(d => String.fromCharCode(idea.pinned.charCodeAt(0) + d) + (Number(idea.pinned[1]) + 1)).filter(sq => /^[a-h][1-8]$/.test(sq) && board.get(sq)?.color === 'w') : [];
    const meaning = pinned?.type === 'p' && line.endsWith('file')
      ? ` Your pawn can still step forward, but it cannot take anything${guarded.length ? `, so it no longer guards ${list(guarded.map(sq => named(board, sq, 'your ')))}` : ''}.`
      : ` A pinned piece cannot leave the ${line} without exposing the piece behind it, so it no longer guards the squares off that line.`;
    if (pinner && m.to === pinner && m.captured) return `${meaning} ${answerLead} takes the ${pinnerName} with ${by}. Why: with the pinning piece gone, the pin is gone.`;
    if (pinner && after.attackers(pinner, 'w').includes(m.to)) return `${meaning} ${answerLead} attacks the ${pinnerName} with ${by}: Black has to trade it or step back. Why: a pin only works while the pinning piece stays on the line, and asking the question now costs you nothing.`;
    if (m.from === idea.behind) return `${meaning} ${answerLead} moves ${by.replace(/ on [a-h][1-8]$/, '')} off the ${line}, which ends the pin.`;
    return `${meaning} You need not react yet: ${bestMove} ${purpose(fen, m)}. Why: the pin only hurts when you want to move that piece, so you can deal with it when that time comes.`;
  }
  const targets = idea.motif === 'fork' ? idea.targets : [idea.front ?? idea.target].filter(Boolean);
  if (!targets.length) return '';
  const parried = m.captured || targets.some(sq => m.from === sq || after.attackers(sq, 'w').includes(m.to));
  if (parried) return ` ${answerLead} is a move by ${purpose(fen, m)}. Why: it deals with the attack and does something useful at the same time.`;
  return ` You do not have to react: the engine’s check finds that taking ${targets.length > 1 ? 'either one' : 'it'} does not pay for Black. Carry on with a move by ${purpose(fen, m)}. Why: answering an attack that does not work wastes a move.`;
}

// A good idea in your own move worth naming: a fork, pin, skewer, discovered attack, mate threat or trapped piece.
function goodIdea(white, black) {
  const board = new Chess(white.before);
  const motifs = moveMotifs(board, white);
  const after = new Chess(white.after);
  const pick = ['fork', 'skewer', 'pin', 'discovered check', 'discovered attack', 'mate threat'].map(name => motifs.find(m => m.motif === name)).find(Boolean);
  if (!pick || (pick.motif === 'pin' && pick.exploited)) return null;
  // A pin Black's reply has already undone (the king castled away, the pinned piece was defended by moving the piece
  // behind) is history: naming it now only confuses.
  if (pick.motif === 'pin' && black) {
    const now = new Chess(black.after), was = new Chess(white.after);
    const [pinned, behind] = [now.get(pick.pinned), now.get(pick.behind)];
    if (pinned?.color !== 'b' || pinned.type !== was.get(pick.pinned)?.type || behind?.color !== 'b' || behind.type !== was.get(pick.behind)?.type) return null;
  }
  // An uncovered attack on a defended piece threatens nothing: taking it would cost more than it wins.
  if (pick.motif === 'discovered attack' && captureGain(withTurn(white.after, 'w'), pick.target, 'w') <= 0) return null;
  // A double attack on pawns is not worth a sentence; a fork needs two pieces of value, or the king.
  if (pick.motif === 'fork' && pick.targets.filter(square => ['k', 'n', 'b', 'r', 'q'].includes(after.get(square)?.type)).length < 2) return null;
  switch (pick.motif) {
    case 'fork': return `Your ${white.san} attacks ${list(pick.targets.map(square => named(after, square, 'Black’s ')))} at once.`;
    case 'skewer': return `Your ${white.san} skewers ${named(after, pick.front, 'Black’s ')} against the ${pieceNames[after.get(pick.behind)?.type]} on ${pick.behind}.`;
    case 'pin': return `Your ${white.san} pins ${named(after, pick.pinned, 'Black’s ')}${pick.absolute ? ' to the king' : ` to the ${pieceNames[after.get(pick.behind)?.type]} on ${pick.behind}`}.`;
    case 'discovered check': return `Your ${white.san} uncovers a check.`;
    case 'discovered attack': {
      const target = named(after, pick.target, 'Black’s ');
      const saved = black && black.from === pick.target;
      return `Your ${white.san} uncovered an attack on ${target}${saved ? `, so Black had to spend the move saving it (${black.san}) instead of on its own plans` : ''}. Why it works: moving one piece out of the way let the piece behind it attack${saved ? ', so you gained a move while Black only reacted.' : black?.captured ? `. Black captured instead of saving it, so once you take back, ${target.replace(/^Black’s /, 'the ')} is still attacked.` : ', so Black has to answer it and you decide what happens next.'}`;
    }
    case 'mate threat': return `Your ${white.san} threatens mate.`;
    default: return null;
  }
}

// Builds the turn comment. `white` and `black` are chess.js verbose moves; `analysis(fen)` returns engine
// analysis (the server passes its cached version).
// `options.strategy` is the game's strategy id, if any; `options.evaluate(fen, uci)` searches one move.
export async function turnComment({ white, black }, analysis, options = {}) {
  const fen = black.after;
  const board = new Chess(fen);
  const [beforeWhite, beforeBlack, now] = [await analysis(white.before), await analysis(black.before), await analysis(fen)];
  const bestWhite = scoreValue(beforeWhite.variations[0].score);
  const bestBlack = scoreValue(beforeBlack.variations[0].score);
  const nowCp = scoreValue(now.variations[0].score);
  const whiteLoss = Math.max(0, bestWhite + bestBlack);
  const blackLoss = Math.max(0, bestBlack + nowCp);
  const insights = [];

  // A forced mate for you outweighs everything else, whoever's mistake allowed it.
  const best = now.variations[0];
  const bestLine = lineWithBoards(fen, best.steps.map(step => step.san));
  if (best.score.type === 'mate' && best.score.value > 0 && (best.score.value === 1 || await mateConfirmed(fen, best.steps[0]))) {
    // Say whether the mate starts with a check, since a quiet first move is the hard part to find.
    const first = new Chess(fen).move(best.steps[0].san);
    // When several checks are possible, say which piece gives the right one: the wrong check can throw the mate away.
    const checks = new Chess(fen).moves({ verbose: true }).filter(move => move.san.endsWith('+') || move.san.endsWith('#'));
    const checkText = checks.length > 1 ? `a check by your ${pieceNames[first.piece]}` : 'a check';
    const text = best.score.value === 1 ? 'There is a mate in one.'
      : `You have a forced mate in ${best.score.value}, starting with ${first.san.endsWith('+') ? checkText : first.captured ? 'a capture' : 'a quiet move'}.`;
    insights.push({ kind: 'opportunity', priority: 0, text: blackLoss >= 150 ? `Black’s ${black.san} was a mistake. ${text}` : text, evidence: { mate: best.score.value } });
    return finish(insights);
  }

  // Check, or Black's threat (a mate, or material Black wins if you ignore it).
  const threat = await threatsBy(fen, 'b', { currentCp: nowCp });
  const threatLine = threat && lineWithBoards(withTurn(fen, 'b'), threat.line);
  if (board.isCheck()) {
    const checker = board.attackers(board.board().flat().find(p => p?.type === 'k' && p.color === 'w').square, 'b')[0];
    insights.push({ kind: 'check', priority: 0, text: `You are in check from ${named(board, checker, 'Black’s ')}.` });
  } else if (threat?.mate) {
    insights.push({ kind: 'threat', priority: 0, text: `Black threatens mate, starting with ${threat.move}.`, evidence: threat });
  } else if (threat && !(nowCp >= 300 && (threat.materialGain ?? 0) < 2)) {
    // When you are clearly winning, a pawn is not worth a warning; a piece or more still is.
    const what = consequence(threatLine, 'your ', fen);
    const discovered = discoveredLead(fen, threat);
    const second = threat.others?.find(other => !(discovered && sameIdea(threat, other)));
    const secondWhat = second && consequence(lineWithBoards(withTurn(fen, 'b'), second.line), 'your ', fen);
    // A second threat gets its own sentence, so a reason after the first one stays readable.
    const also = second ? ` Black also threatens ${second.move}${secondWhat ? `, ${secondWhat}` : ''}.` : '';
    // Black's last move uncovered the attack this threat carries out: one sentence for both, not the same news twice.
    const uncovered = uncoveredLead(fen, black, threat);
    const lead = uncovered ?? discovered ?? `Black threatens ${threat.move}${what ? `, ${what}` : ''}`;
    // How to answer it: the options, so the player weighs them instead of grabbing the first one. A discovered
    // attack is met by the target, not by the piece that moves, so it gets the engine's answer instead.
    const options = !second && !discovered ? threatOptions(fen, threat) : null;
    // Otherwise say how the best answer meets it, and why, so the comment is advice and not only an observation.
    const answer = options ? '' : await threatAnswer(fen, threat, now);
    insights.push({ kind: 'threat', priority: 2, text: `${lead}.${also}${options ? ` ${options.summary} Weigh each one in Before you move, below.` : answer}`, evidence: { ...threat, uncovered: Boolean(uncovered) } });
  }

  // Black's mistake: the best line now wins at least two pawns' worth, or the evaluation jumped to a clear edge.
  // A capture of something you left loose is rarely Black's mistake, so it needs a larger loss to be called one.
  const threshold = black.captured ? 250 : 150;
  // Taking what your own move left en prise is not Black's mistake, whatever a shallow search says.
  const tookYourPiece = black.captured && black.to === white.to;
  if (!tookYourPiece && blackLoss >= threshold && (bestLine.settledGain >= 2 || (blackLoss >= Math.max(200, threshold) && nowCp >= 120))) {
    const longer = lineWithBoards(fen, best.steps.map(step => step.san), 6);
    const text = opportunity(fen, longer);
    insights.push({ kind: 'opportunity', priority: 1, text: `Black’s ${black.san} was a mistake. ${text}`, evidence: { blackLoss, line: longer.plies.map(p => p.san), rescue: /ends the attack on your/.test(text) } });
  }

  // Material you can win now, even when Black's last move was not the mistake (you may have missed it last turn,
  // or Black is already lost). Plan advice must never hide it. A small or late win is confirmed by a deeper search.
  // Taking back what Black just took is not a win: the recapture note below covers it.
  const retakes = black.captured && best.steps[0].to === black.to;
  if (!insights.some(i => i.kind === 'opportunity') && !board.isCheck() && best.score.type !== 'mate' && !retakes) {
    let longer = lineWithBoards(fen, best.steps.map(step => step.san), 6);
    let gain = longer.settledGain;
    if (gain >= 1.5 && gain !== Infinity && gain < 3) {
      const deeper = (await analyse(fen, { depth: 18, plies: 8, rootMove: best.steps[0].uci })).variations[0];
      if (deeper) { longer = lineWithBoards(fen, deeper.steps.map(step => step.san), 6); gain = Math.min(gain, longer.settledGain); }
    }
    if (gain >= 2 && gain !== Infinity) {
      insights.push({ kind: 'opportunity', priority: 1, text: opportunity(fen, longer), evidence: { gain, line: longer.plies.map(p => p.san) }, available: true });
    }
  }

  // When Black's mistake hands you more than Black's threat would win, the threat is not the point.
  const chance = insights.find(i => i.kind === 'opportunity');
  const lesser = insights.findIndex(i => i.kind === 'threat' && !i.evidence?.mate && chance && (i.evidence?.materialGain ?? 0) < Math.min(bestLine.settledGain, 9));
  if (lesser >= 0) insights.splice(lesser, 1);

  // Your own move: a mistake, said either as how Black can punish it or as what you missed.
  // In a position that stays clearly won, a slightly slower win is not a mistake worth interrupting for.
  const stillWinning = -bestBlack >= 300;
  // Playing the engine's own move is never a mistake: a gap then is only search noise, which is large in won positions.
  const playedBest = beforeWhite.variations[0].steps[0]?.san === white.san;
  // Neither is an even trade that Black completed while you stay clearly ahead: trading down when ahead is the plan
  // a beginner should learn, even if the engine finds a way to keep more.
  const evenTrade = white.captured && black.captured && black.to === white.to && points[white.captured] === points[black.captured];
  const excused = playedBest || -bestBlack >= 1000 || (stillWinning && evenTrade);
  if (!excused && whiteLoss >= (stillWinning ? 300 : 150)) {
    const refutation = beforeBlack.variations[0].steps.map(step => step.san);
    // Taking back what your capture took is a trade, not a punishment.
    const retook = white.captured && refutation[0] && new Chess(black.before).move(refutation[0]).to === white.to;
    const what = retook ? '' : consequence(lineWithBoards(black.before, refutation), 'your ', black.before);
    const cause = what ? guardLost(white, new Chess(black.before).move(refutation[0])) : '';
    // What your move led to in the engine's line, so the better move is only credited with what it adds.
    const played = lineWithBoards(white.before, [white.san, ...beforeBlack.variations[0].steps.map(step => step.san)], 6);
    const first = beforeWhite.variations[0];
    const mateHolds = first.score.type !== 'mate' || first.score.value === 1 || await mateConfirmed(white.before, first.steps[0]);
    const stronger = missed(white.before, mateHolds ? first : { ...first, score: { type: 'cp', value: 0 } }, played.settledGain, whiteLoss);
    // With no material at stake, say what Black's best reply does instead, so the flaw can be seen on the board.
    const reply = !what && refutation[0] ? replyPurpose(black.before, refutation[0]) : '';
    const replyText = reply ? `it let Black play ${refutation[0]}${refutation[0] === black.san ? '' : ' (which Black did not find)'}, ${reply}. ` : '';
    // A quiet refutation wins nothing by itself. When it defends the piece your better move would have taken, say
    // so; otherwise say the material comes later in the engine's line, not from the reply.
    let refMove = null;
    try { refMove = refutation[0] ? new Chess(black.before).move(refutation[0]) : null; } catch { /* Unplayable. */ }
    const quiet = refMove && !refMove.captured && !/[+#]$/.test(refMove.san);
    let guarded = '';
    if (quiet && first.steps[0]) {
      let target = null;
      try { target = new Chess(white.before).move(first.steps[0].san); } catch { /* Unplayable. */ }
      const afterRef = new Chess(refMove.after);
      if (target?.captured && afterRef.get(target.to)?.color === 'b' && afterRef.attackers(target.to, 'b').includes(refMove.to)
        && !new Chess(black.before).attackers(target.to, 'b').includes(refMove.from)) {
        guarded = `it let Black play ${refutation[0]}${refutation[0] === black.san ? '' : ' (which Black did not find)'}, which defends ${named(afterRef, target.to, 'Black’s ')}. `;
      }
    }
    const text = guarded ? `Your ${white.san} was a ${whiteLoss >= 300 ? 'blunder' : 'mistake'}: ${guarded}${upper(stronger)}`
      : what && quiet ? `Your ${white.san} was a ${whiteLoss >= 300 ? 'blunder' : 'mistake'}: Black ${refutation[0] === black.san ? 'answered' : 'could answer'} ${refutation[0]}, and in the engine’s line (${refutation.slice(0, 5).join(' ')}) Black ends up ${what}. ${cause ? `Why: ${cause} ` : ''}${stronger}`
      : what
      ? `Your ${white.san} was a ${whiteLoss >= 300 ? 'blunder' : 'mistake'}: Black ${refutation[0] === black.san ? 'answered' : 'could answer'} ${refutation[0]}, ${what}. ${cause ? `Why: ${cause} ` : ''}${stronger}`
      : stronger.includes(' was stronger') ? `Your ${white.san} was a ${whiteLoss >= 300 ? 'blunder' : 'mistake'}: ${replyText}${replyText ? upper(stronger) : stronger}`
      : `Your ${white.san} missed a stronger move: ${stronger}`;
    insights.push({ kind: 'your mistake', priority: 3, text, evidence: { whiteLoss, refutation } });
  }

  // Black just captured and you can win the material back: the obvious move still needs saying.
  if (black.captured && !board.isCheck()) {
    // The engine's first choice, or another of its top moves within half a pawn of it; a recapture that is much
    // worse is not suggested. When something stronger wins material, the opportunity above says so.
    const top = nowCp;
    const good = now.variations.filter(v => scoreValue(v.score) >= top - 50).map(v => v.steps[0].san);
    const regain = new Chess(fen).moves({ verbose: true }).find(move => move.to === black.to && move.captured && good.includes(move.san));
    const stronger = insights.find(i => i.kind === 'opportunity' && i.available);
    // A recapture Black can answer by taking again is counted as the whole exchange, not the first capture.
    const net = regain ? captureGain(fen, black.to, 'w') : 0;
    const retaken = regain && new Chess(regain.after).moves({ verbose: true }).find(move => move.to === black.to && move.captured);
    // Black's capture took back on the square where your own capture landed: that trade is complete and counted
    // above, so a further capture there is a new gain, not a recapture of what Black took.
    const completed = white.captured && white.to === black.to;
    const loose = regain && named(new Chess(fen), black.to, 'Black’s ');
    // Why Black cannot take back: a piece that attacks the square but is pinned.
    const pinnedOut = () => {
      if (!regain || retaken) return '';
      const after = new Chess(regain.after);
      const stuck = after.attackers(black.to, 'b').map(square => ({ square, by: pinnedBy(after.fen(), square) })).find(x => x.by);
      return stuck ? ` Black cannot take back: ${named(after, stuck.square, 'Black’s ')} is pinned to its king by ${named(after, stuck.by, 'your ')}.` : ' Nothing of Black’s can take back.';
    };
    if (completed && regain && !stronger && retaken && net < values[regain.captured]) {
      insights.push({ kind: 'recapture', priority: 1, text: `Now ${loose} looks loose, but if you take it with ${regain.san}, Black takes again with ${retaken.san}: count the whole exchange first. ${net > 0 ? `In the end you win ${pointWord(net)}.` : 'It does not win anything.'}`, evidence: { square: black.to } });
    }
    else if (completed && regain && !stronger) {
      insights.push({ kind: 'recapture', priority: 1, text: `Now ${loose} is loose too: ${regain.san} wins it, ${regain.captured === 'p' ? 'a pawn' : `a ${pieceNames[regain.captured]}`} more for you.${pinnedOut()}`, evidence: { square: black.to } });
    }
    else if (regain && !stronger && retaken && net < values[regain.captured]) {
      const lost = black.captured;
      insights.push({ kind: 'recapture', priority: 1, text: `Black took your ${pieceNames[lost]} on ${black.to}. You can take back with ${regain.san}, but Black takes again with ${retaken.san}, so count the whole exchange: ${net > 0 ? `in the end you win back ${pointWord(net)}` : `it does not win the ${pieceNames[lost]} back`}. Why: count every capture on a square to the end before you start an exchange.`, evidence: { square: black.to } });
    }
    else if (regain && !stronger) {
      // What the recapture nets in points, so trades are counted every time they happen.
      const lost = black.captured, got = regain.captured;
      const tally = points[got] === points[lost] ? `${lost === got ? `${article(got)} for ${article(lost)}` : `${article(got)} for ${article(lost)}, both worth ${points[got]}`}: an even trade`
        : points[got] > points[lost] ? `you come out ${pointWord(points[got] - points[lost])} ahead (${article(got)}, ${worthOf(got)}, for ${article(lost)}, ${worthOf(lost)})`
        : `that gets back ${points[got]} of the ${pointWord(points[lost])} your ${pieceNames[lost]} was worth`;
      insights.push({ kind: 'recapture', priority: 1, text: `Black took your ${pieceNames[lost]} on ${black.to}: you can recapture with ${regain.san}, ${tally}.${recaptureWhy(fen, regain)}`, evidence: { square: black.to } });
    }
    else if (stronger && new Chess(fen).moves({ verbose: true }).some(move => move.to === black.to && move.captured)) {
      // Only offer the recapture when it does not lose material itself.
      const safe = captureGain(fen, black.to, 'w') > 0;
      stronger.text = `Black took on ${black.to}. ${safe ? 'You can take back, but look for something stronger first.' : 'Do not take back: Black would win more on that square. Look for something stronger.'} ${stronger.text}`;
    }
  }

  // A trade you started and Black completed: count it in points, so piece values become second nature.
  // Black took back on the square where you captured, you are behind so far, but you can take back again: the
  // exchange is still going (Qxf7 Qxf7, then Nxf7). Count it to the end instead of calling your piece lost.
  // An even trade so far (Bxf5 gxf5, then Nxf5) is complete, and the next capture wins a loose piece: see above.
  const retake = white.captured && black.captured && black.to === white.to && points[white.captured] < points[black.captured] && captureGain(fen, white.to, 'w') > 0
    && new Chess(fen).moves({ verbose: true }).filter(m => m.to === white.to && m.captured).sort((a, b) => points[a.piece] - points[b.piece])[0];
  if (retake) {
    const got = white.captured, gave = black.captured, more = black.piece;
    const net = points[got] + points[more] - points[gave];
    const result = more === gave
      ? `you trade ${pieceNames[gave]}s and keep the ${pieceNames[got]} you took${net > 0 ? `: ${pointWord(net)} ahead` : ''}`
      : `in all you get Black’s ${pieceNames[got]} and ${pieceNames[more]} for your ${pieceNames[gave]}: ${net > 0 ? `${pointWord(net)} ahead` : net === 0 ? 'an even trade' : `${pointWord(-net)} down`}`;
    for (let i = insights.length - 1; i >= 0; i--) if (insights[i].kind === 'recapture' && insights[i].evidence?.square === black.to) insights.splice(i, 1);
    insights.push({ kind: 'recapture', priority: 1, evidence: { square: black.to },
      text: `You took Black’s ${pieceNames[got]} on ${white.to} and Black took your ${pieceNames[gave]}, but the exchange is not over. Take back with ${retake.san} and ${result}. Why: count an exchange to its last capture before you judge it.` });
  }
  else if (white.captured && black.captured && black.to === white.to && black.captured !== 'k') {
    // An exchange Black started on the same square a move earlier (…Nxc5 dxc5 …Rxc5) is counted whole: two of your
    // pieces for one of Black's is not "a pawn for a knight".
    const prior = options.prior?.color === 'b' && options.prior.captured && options.prior.to === white.to ? options.prior : null;
    const got = white.captured, gave = black.captured;
    const gaveWorth = points[gave] + (prior ? points[prior.captured] : 0);
    const losing = points[got] < gaveWorth;
    const pair = `your ${pieceNames[gave]} for Black’s ${pieceNames[got]}`, valued = `your ${pieceNames[gave]} (${worthOf(gave)}) for Black’s ${pieceNames[got]} (${worthOf(got)})`;
    const diff = Math.abs(points[got] - gaveWorth);
    const whole = prior ? `On ${white.to} you lost your ${pieceNames[prior.captured]} and then your ${pieceNames[gave]} (${pointWord(gaveWorth)} in all) for Black’s ${pieceNames[got]} (${worthOf(got)})` : '';
    const text = prior ? (diff === 0 ? `${whole}: an even exchange.` : losing ? `${whole}: the exchange cost you ${pointWord(diff)}.` : `${whole}: you come out ${pointWord(diff)} ahead.`)
      : points[got] === points[gave] ? `You traded ${pair}${got === gave ? '' : `, both worth ${points[got]}`}: an even trade.`
      : !losing ? `You traded ${valued}: you come out ${pointWord(diff)} ahead.`
      : whiteLoss < 80 ? `You gave ${valued}: ${pointWord(diff)} less in material, but the position makes up for it.`
      : `You gave ${valued}: that trade cost you ${pointWord(diff)}.`;
    // What the trade means beyond the count: whether trading suits you now, and any file it opened.
    const lead = material(board, 'w');
    const context = points[got] !== gaveWorth ? ''
      : lead >= 2 ? ' Why it is good for you: you are ahead in material, and with fewer pieces left Black has fewer ways to fight back.'
      : lead <= -2 ? ' Careful: you are behind in material, and every even trade leaves Black fewer pieces to make mistakes with. Keep pieces on when you can.'
      : '';
    const was = planFeatures(white.before, 'w'), is = planFeatures(fen, 'w');
    const opened = is.openFiles.find(f => !was.openFiles.includes(f)) ?? is.halfOpenFiles.find(f => !was.halfOpenFiles.includes(f) && !was.openFiles.includes(f));
    // Say which pawn left the file, and what a rook there would do, so the claim can be checked on the board.
    const left = white.piece === 'p' && white.from[0] === opened ? `your ${opened}-pawn left it when it took on ${white.to}`
      : black.piece === 'p' && black.from[0] === opened ? `Black’s ${opened}-pawn left it when it took on ${black.to}` : '';
    const blocker = opened && board.board().flat().filter(p => p?.type === 'p' && p.color === 'b' && p.square[0] === opened).sort((a, b) => a.square[1] - b.square[1])[0];
    const openText = !opened ? '' : is.openFiles.includes(opened)
      ? ` The trade opened the ${opened}-file${left ? `: ${left}, and no pawns are left on it` : ''}. Why it matters: a rook there reaches into Black’s half, so think about who gets there first.`
      : ` The trade half-opened the ${opened}-file for you${left ? `: ${left}` : ''}, so no pawn of yours stands on it${blocker ? `, only Black’s pawn on ${blocker.square}` : ''}. Why it matters: a rook on the ${opened}-file would attack ${blocker ? `that pawn, and Black would have to keep defending it` : 'down the file'}.`;
    insights.push({ kind: 'trade', priority: losing && whiteLoss >= 80 ? 3.5 : 4.8, text: `${text}${context}${openText}`, evidence: { got, gave } });
  }

  // A tactic in Black's move aimed at your pieces: a pin, fork, skewer or uncovered attack.
  // An uncovered attack on a piece that is defended well enough is no threat, and naming it only alarms.
  // An uncovered attack the threat sentence already describes is not repeated.
  const blackIdea = moveMotifs(new Chess(black.before), black).find(motif => ['pin', 'fork', 'skewer', 'discovered attack'].includes(motif.motif) && !motif.exploited
    && (motif.motif !== 'discovered attack' || (captureGain(withTurn(fen, 'b'), motif.target, 'b') > 0 && !insights.some(i => i.kind === 'threat' && i.evidence?.to === motif.target))));
  if (blackIdea) {
    const after = new Chess(fen);
    // "Rdg8" needs the d to say which rook went: say it in words too.
    const says = black.piece !== 'p' && black.san.replace(/[x+#]/g, '').length > 3 ? `Black’s ${black.san} (the ${pieceNames[black.piece]} from ${black.from} to ${black.to})` : `Black’s ${black.san}`;
    const text = blackIdea.motif === 'pin' ? `${says} pins ${named(after, blackIdea.pinned, 'your ')}${blackIdea.absolute ? ' to your king' : ` to your ${pieceNames[after.get(blackIdea.behind)?.type]}`}.`
      : blackIdea.motif === 'fork' ? `${says} attacks ${list(blackIdea.targets.map(square => named(after, square, 'your ')))} at once.`
      : blackIdea.motif === 'skewer' ? `${says} skewers ${named(after, blackIdea.front, 'your ')}.`
      : `${says} uncovers an attack on ${named(after, blackIdea.target, 'your ')}.`;
    // What it means and what to do about it; a real threat already gets its answer above.
    // With a game strategy, describe the plan's move when it is the one Show the move will give.
    const planned = options.strategy && !(threat && !threat.mate)
      ? await strategyChoice(fen, now, options.strategy, options.evaluate ?? ((f, uci) => analyse(f, { rootMove: uci })), { lastBlack: black }).catch(() => null) : null;
    const answer = threat && !threat.mate ? '' : planned?.choice
      ? ideaAnswer(fen, blackIdea, { variations: [planned.choice.line] }, planned.choice.name) : ideaAnswer(fen, blackIdea, now);
    insights.push({ kind: 'black idea', priority: 4.5, text: `${text}${answer}`, evidence: blackIdea, answered: Boolean(answer) });
  }

  // A Black queen, rook or bishop that now aims at a square next to your king, with no threat behind it: say why it is
  // harmless, so it does not look overlooked. A square Black supports is left to the threat check above.
  if (!threat && !blackIdea && ['q', 'r', 'b'].includes(black.piece)) {
    const after = new Chess(fen), before = new Chess(black.before);
    const king = after.board().flat().find(p => p?.color === 'w' && p.type === 'k').square;
    const near = ['-1', '0', '1'].flatMap(f => ['-1', '0', '1'].map(r => String.fromCharCode(king.charCodeAt(0) + Number(f)) + (Number(king[1]) + Number(r))))
      .filter(sq => sq !== king && /^[a-h][1-8]$/.test(sq) && after.get(sq)?.color !== 'b');
    const aimed = near.find(sq => after.attackers(sq, 'b').includes(black.to) && !before.attackers(sq, 'b').includes(black.from));
    if (aimed && after.attackers(aimed, 'b').length === 1 && after.attackers(aimed, 'w').length) {
      const guards = after.attackers(aimed, 'w').map(sq => sq === king ? 'your king' : named(after, sq, 'your '));
      const name = pieceNames[black.piece];
      insights.push({ kind: 'black idea', priority: 4.6, answered: true, evidence: { aimed },
        text: `Black’s ${black.san} aims the ${name} at ${aimed}, next to your king. It is not a threat yet: ${list(guards)} ${guards.length > 1 ? 'cover' : 'covers'} ${aimed} and nothing of Black’s supports it there, so the ${name} would simply be taken. Why it matters: if Black brings a second piece to back it up, it becomes one, so keep ${aimed} covered.` });
    }
  }

  // A piece of yours that can be taken, unless the threat above already covers it.
  // The pass search is the better judge of what can really be lost, so a loose piece is only mentioned when it
  // confirms a threat; a pawn that a tactic would win back is not called loose.
  const covered = new Set([threat?.to, ...(threat?.others ?? []).map(other => other.to), ...(threatLine?.plies.filter(ply => ply.color === 'b' && ply.captured).map(ply => ply.to) ?? [])]);
  const exposed = threat && !board.isCheck() && piecesEnPrise(fen, 'w').find(entry => !covered.has(entry.square) && entry.type !== 'p');
  if (exposed) {
    insights.push({ kind: 'en prise', priority: 4, text: `Your ${pieceNames[exposed.type]} on ${exposed.square} can be taken: it has ${exposed.defenders.length ? 'too few defenders' : 'no defender'}.`, evidence: exposed });
  }
  if (whiteLoss < 80) {
    const idea = goodIdea(white, black);
    if (idea) insights.push({ kind: 'good idea', priority: 5, text: idea });
  }
  // After a trade or a named idea, the observation alone leaves the player without a next step, so the plan follows.
  if (insights.every(i => ['trade', 'good idea'].includes(i.kind) || (i.kind === 'black idea' && !i.answered))) {
    const { text, move } = await planWithMove(fen, now, { strategy: options.strategy, taughtKnown: options.taughtKnown, evaluate: options.evaluate ?? ((f, uci) => analyse(f, { rootMove: uci })), last: { white, black } });
    insights.push({ kind: 'plan', priority: 6, text, move });
  }
  return finish(insights);
}

// Why take back with this piece when others could too: what it leaves on the square and what it opens.
export function recaptureWhy(fen, regain) {
  const board = new Chess(fen);
  if (new Set(board.moves({ verbose: true }).filter(m => m.to === regain.to && m.captured).map(m => m.from)).size < 2) return '';
  const after = new Chess(regain.after);
  const reasons = [];
  if (regain.piece === 'p') {
    const covers = [-1, 1].map(df => String.fromCharCode(regain.to.charCodeAt(0) + df) + (Number(regain.to[1]) + 1)).filter(sq => /^[a-h][1-8]$/.test(sq));
    if (['d4', 'e4', 'd5', 'e5'].includes(regain.to)) reasons.push(`it puts a pawn back in the centre, where it controls ${list(covers)}`);
    // Only a rook already on the pawn's old file, with nothing of yours in front of it, gains from the open line.
    const file = regain.from[0], own = after.board().flat().filter(p => p?.color === 'w' && p.square[0] === file);
    if (own.length === 1 && own[0].type === 'r') reasons.push(`it opens the ${file}-file for your rook on ${own[0].square}`);
    if (!reasons.length && after.attackers(regain.to, 'b').length) reasons.push('if Black takes again, you lose only a pawn, not a piece');
  } else if (['n', 'b'].includes(regain.piece) && regain.from[1] === '1') reasons.push(`it brings your ${pieceNames[regain.piece]} on ${regain.from} into play at the same time`);
  return reasons.length ? ` Why with the ${regain.piece === 'p' ? `${regain.from[0]}-pawn` : `${pieceNames[regain.piece]} on ${regain.from}`}: ${reasons.join(', and ')}.` : '';
}

// What the engine's best move would have achieved, for a move that missed it.
// A long mate found at the usual depth sometimes disappears two plies deeper, so a mate is only announced once a
// deeper search starting with the same move still finds it. A mate in one is checked by the rules already.
export async function mateConfirmed(fen, step) {
  const deeper = (await analyse(fen, { depth: 18, rootMove: step.uci ?? step.from + step.to + (step.promotion ?? '') })).variations[0];
  return deeper?.score.type === 'mate' && deeper.score.value > 0;
}

function missed(fen, variation, playedGain = 0, lossCp = Infinity) {
  // Six plies, so a capture that is answered by a recapture two moves later is not reported as a clean win.
  const line = lineWithBoards(fen, variation.steps.map(step => step.san), 6);
  const best = line.plies[0]?.san;
  if (variation.score.type === 'mate' && variation.score.value > 0) return variation.score.value === 1 ? `${best} was checkmate.` : `${best} started a forced mate.`;
  const key = keyMotif(line);
  const before = new Chess(fen);
  if (key?.ply === 0 && key.motif === 'hanging piece') return `${best} would have won Black’s ${pieceNames[key.captured]} on ${key.square}.`;
  if (key?.ply === 0 && key.motif === 'fork') {
    const after = new Chess(lineBoard(line, 1));
    return `${best} would have forked ${list(key.targets.map(square => named(after, square, 'Black’s ')))}.`;
  }
  // The line is the engine's guess at best play, so say so rather than promising the material.
  // Credit material only when the evaluation gap is about as large: otherwise your move wins much of it too.
  if (line.settledGain >= 1 && line.settledGain - playedGain >= 2 && lossCp >= (line.settledGain - 1) * 100) return `${best} was stronger; in the engine’s line it wins ${materialPhrase(line)}.`;
  // A better move that pins a piece to a more valuable one: the pin is its point, as the turn before may have said.
  const pin = line.plies[0]?.motifs?.find(m => m.motif === 'pin');
  if (pin) {
    const after = new Chess(lineBoard(line, 1));
    const [front, behind] = [after.get(pin.pinned), after.get(pin.behind)];
    if (front?.color === 'b' && behind?.color === 'b' && (pin.absolute || points[behind.type] > points[front.type])) {
      return `${best} was stronger: it pins ${named(after, pin.pinned, 'Black’s ')} to ${pin.absolute ? 'Black’s king, so it cannot move' : `${named(after, pin.behind, 'Black’s ')}, so it cannot move without exposing the ${pieceNames[behind.type]}`} (engine’s line: ${variation.steps.slice(0, 5).map(step => step.san).join(' ')}).`;
    }
  }
  // A quiet better move: say what it prepares in the engine's line, so "was stronger" comes with a reason.
  const prepares = lineReason(fen, variation.steps.map(step => step.san));
  return prepares ? `${best} was stronger: it ${prepares} (engine’s line: ${variation.steps.slice(0, 5).map(step => step.san).join(' ')}).` : `${best} was stronger.`;
}

// A sentence that starts with a pawn move (e4, exd5) keeps it in lower case: “E4” is not a move.
const upper = text => text && !/^[a-h](?:[1-8]|x[a-h])/.test(text) ? text[0].toUpperCase() + text.slice(1) : text;
// What a Black move aims at, for explaining a quiet mistake: "attacking your pawn on d4".
function replyPurpose(fen, san) {
  let move;
  try { move = new Chess(fen).move(san); } catch { return ''; }
  const after = new Chess(move.after);
  const hits = after.board().flat().filter(p => p?.color === 'w' && p.type !== 'k' && after.attackers(p.square, 'b').includes(move.to)
    && !new Chess(fen).attackers(p.square, 'b').includes(move.from)).sort((x, y) => points[y.type] - points[x.type]);
  if (hits.length) return `attacking ${list(hits.slice(0, 2).map(p => `your ${pieceNames[p.type]} on ${p.square}`))}`;
  return '';
}

function finish(insights) {
  // Two points at most, so the comment can be read at a glance.
  const chosen = insights.sort((a, b) => a.priority - b.priority).slice(0, 2);
  // Tell the story in move order: your move, Black's reply, then what to watch now.
  const order = { 'your mistake': 0, 'good idea': 0, trade: 0.5, recapture: 1, opportunity: 1, 'black idea': 1, check: 2, threat: 2, 'en prise': 3, plan: 4 };
  // A strong move that rescues a threatened piece reads best after the threat it answers.
  const place = insight => order[insight.kind] + (insight.evidence?.rescue ? 1.5 : 0);
  chosen.sort((a, b) => place(a) - place(b));
  const titles = { check: 'You are in check', threat: 'Watch Black’s threat', opportunity: lead => lead.available ? 'Material to win' : 'Black slipped', recapture: 'Take back', 'black idea': 'Black’s idea', 'your mistake': 'Your move had a flaw', 'en prise': 'A piece is loose', 'good idea': 'Good idea', trade: 'Count the trade', plan: 'Your next step' };
  const lead = insights.sort((a, b) => a.priority - b.priority)[0];
  const title = typeof titles[lead.kind] === 'function' ? titles[lead.kind](lead) : titles[lead.kind];
  return { title: lead.evidence?.mate ? 'Mate is available' : title, explanation: chosen.map(i => i.text).join(' '), question: '', steps: [], insights: chosen.map(({ kind, evidence }) => ({ kind, evidence })),
    planText: chosen.find(i => i.kind === 'plan')?.text ?? null, planMove: chosen.find(i => i.kind === 'plan')?.move ?? null };
}

