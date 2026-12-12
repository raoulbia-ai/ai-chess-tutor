// Middlegame lessons: what established chess teaching says about the kind of position on the board.
// The opening strategies (lib/strategy.mjs) end once the set-up is built or its base pawn is gone. From then on the
// tutor recognises the middlegame the game has reached (an isolated pawn, a lead in development, a pawn on e5 …) and
// teaches it once: what is on the board, why it matters and what Black wants, the plan, the usual mistake, and a
// model game. Later it only says when a move belongs to that lesson, each kind of link once.
//
// The lessons are written for this app from standard middlegame theory (Nimzowitsch's My System, Soltis's Pawn
// Structure Chess and others); each one names the player it goes back to. `test/middlegame.test.mjs` replays the
// model games and checks that the lesson is recognised in them.
//
// A lesson is only given when its picture holds on the board, held a move ago too (not in the middle of an exchange),
// and the engine agrees: one of its good lines carries the lesson's plan out. Pure chess.js otherwise, no model call.
import { Chess } from 'chess.js';
import { scoreValue } from './engine.mjs';
import { captureGain, moveEffects, pieceNames, values, withTurn } from './analysis.mjs';
import { isOutpost, weakPawns } from './positional.mjs';

const files = 'abcdefgh';
const f = square => files.indexOf(square[0]);
const r = square => Number(square[1]);
const list = items => items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : items[0] ?? '';

// A move counts as good when it is within this many centipawns of the engine's best.
const good = 50;
// Lessons start here: earlier moves belong to the opening.
const firstMove = 8;
// At least this many half-moves between two new lessons, and at most this many lessons in a game.
const gap = 8, most = 3;

// ---- Reading the board --------------------------------------------------------------------------------------

function read(fen) {
  const board = new Chess(fen);
  const pieces = board.board().flat().filter(Boolean);
  const of = (color, type) => pieces.filter(p => p.color === color && p.type === type);
  const pawns = color => of(color, 'p');
  const on = (color, file) => pawns(color).filter(p => p.square[0] === file);
  const king = color => of(color, 'k')[0].square;
  const minors = color => [...of(color, 'n'), ...of(color, 'b')];
  const points = color => pieces.filter(p => p.color === color && p.type !== 'k').reduce((sum, p) => sum + values[p.type], 0);
  const rights = fen.split(' ')[2];
  const homeRank = { w: 1, b: 8 };
  const home = color => [...of(color, 'n').filter(p => ['b', 'g'].includes(p.square[0]) && r(p.square) === homeRank[color]),
    ...of(color, 'b').filter(p => ['c', 'f'].includes(p.square[0]) && r(p.square) === homeRank[color])];
  const inCentre = color => ['d', 'e'].includes(king(color)[0]) && Math.abs(r(king(color)) - homeRank[color]) <= 1;
  // The side the king lives on once it has left the centre.
  const side = color => inCentre(color) ? null : f(king(color)) >= 5 ? 'king' : f(king(color)) <= 2 ? 'queen' : null;
  const open = [...files].filter(file => !on('w', file).length && !on('b', file).length);
  const halfOpen = [...files].filter(file => !on('w', file).length && on('b', file).length);
  return { fen, board, pieces, of, pawns, on, king, minors, rights, home, inCentre, side, open, halfOpen,
    number: Number(fen.split(' ')[5]), queens: of('w', 'q').length > 0 && of('b', 'q').length > 0,
    lead: points('w') - points('b'), at: (square, color, type) => { const p = board.get(square); return Boolean(p) && p.color === color && p.type === type; } };
}

// Few pieces left: the middlegame lessons no longer apply.
const endgame = c => {
  const pieces = c.pieces.filter(p => !['p', 'k'].includes(p.type));
  return pieces.length <= 6 && !(c.queens && pieces.length > 4);
};

// What a move does, for deciding whether it belongs to a lesson.
const zone = square => { const out = []; for (let df = -1; df <= 1; df++) for (let dr = -1; dr <= 1; dr++) if (files[f(square) + df] && r(square) + dr >= 1 && r(square) + dr <= 8) out.push(files[f(square) + df] + (r(square) + dr)); return out; };
const heavy = move => ['r', 'q'].includes(move.piece);
// The move aims the piece at more of the squares around Black's king than before.
function aimsAtKing(c, move) {
  if (['p', 'k'].includes(move.piece)) return false;
  const after = new Chess(move.after), around = zone(c.king('b'));
  const hits = (board, square) => around.filter(sq => board.attackers(sq, 'w').includes(square)).length;
  return hits(after, move.to) >= 2 && hits(after, move.to) > hits(c.board, move.from);
}
// The move attacks something Black has to look after: a bigger piece, or one that could now be won.
function threatens(move) {
  if (move.captured) return false;
  const again = (() => { try { return withTurn(move.after, 'w'); } catch { return null; } })();
  if (!again) return false;
  const after = new Chess(move.after);
  return after.board().flat().some(p => p?.color === 'b' && !['k', 'p'].includes(p.type) && after.attackers(p.square, 'w').includes(move.to)
    && !new Chess(move.before).attackers(p.square, 'w').includes(move.from) && captureGain(again, p.square, 'w') > 0);
}
// An even exchange of pieces: what is taken is worth what Black takes back.
const trades = move => Boolean(move.captured) && move.captured !== 'p' && values[move.captured] === values[move.piece]
  && new Chess(move.after).attackers(move.to, 'b').length > 0;
// The move attacks a square it did not attack before.
const newlyHits = (move, square) => new Chess(move.after).attackers(square, 'w').includes(move.to) && !new Chess(move.before).attackers(square, 'w').includes(move.from);
// A pawn move that meets a Black pawn, so that pawns can be exchanged.
const breaks = move => move.piece === 'p' && !move.captured && (moveEffects(move.before, move).attacks.some(p => p.type === 'p')
  || new Chess(move.after).attackers(move.to, 'b').some(sq => new Chess(move.after).get(sq).type === 'p'));
// A knight that could jump to a square, or is there already.
const knightFor = (c, square) => c.of('w', 'n').find(p => p.square === square || (Math.abs(f(p.square) - f(square)) * Math.abs(r(p.square) - r(square)) === 2));

// ---- The lessons --------------------------------------------------------------------------------------------
// `when(c)` returns what the texts need, or null when the picture is not on the board. `serves(c, move, facts)` says how
// a White move carries the plan out (a key of `links`), or null. `range` is the evaluation, in centipawns for White, in
// which the lesson makes sense. `against(c, move)` is true for a move the lesson warns about: it is not given next to
// advice to play one. `exact` lessons are only given when the tutor's move carries them out. Earlier lessons are more
// urgent or more specific, so they are taught first.
const playable = [-300, 500];
const lessons = [
  {
    id: 'lead-in-time', name: 'Use a lead in development before it fades', range: [-120, 400], until: 22,
    when(c) {
      if (!c.queens || !c.side('w') || !c.inCentre('b') || c.home('b').length < c.home('w').length) return null;
      const lines = ['d', 'e'].filter(file => c.open.includes(file) || c.halfOpen.includes(file));
      // Behind a closed centre Black's king is in no hurry, and the lead is worth little.
      if (!lines.length || c.lead > 2 || c.lead < -3) return null;
      return { lines, open: lines.filter(file => c.open.includes(file)), behind: c.lead < 0 ? -c.lead : 0, king: c.king('b'), canCastle: /[kq]/.test(c.rights) };
    },
    teach: x => ({
      board: `${x.behind ? `You are ${x.behind === 1 ? 'a pawn' : `${x.behind} points`} behind in material, but ahead in time` : 'You are ahead in time'}: you have castled and Black’s king is still on ${x.king}${x.open.length ? `, with the ${list(x.open)}-file${x.open.length > 1 ? 's' : ''} open` : ''}.`,
      why: `A lead in development is temporary.${x.canCastle ? ' Once Black has castled and brought the last pieces out, it is gone' : ' Black needs only a few quiet moves to bring the king to safety'}, so turn it into something while it lasts.`,
      plan: 'Open lines toward Black’s king, put a rook on them, and prefer moves with a threat: each one costs Black a move.',
      mistake: 'trading queens or playing slowly. Both give Black the time to get safe.',
      model: 'Paul Morphy’s “Opera Game” (Paris, 1858). He gave up material to keep Black’s king in the centre, and mated it there.',
    }),
    links: {
      file: () => 'your rook takes a line toward Black’s king while that king is still in the centre',
      tempo: () => 'Black has to answer a threat instead of bringing the king to safety',
      open: () => 'it opens the position while your pieces are out and Black’s king is not safe',
      castling: () => 'it keeps Black’s king from castling',
    },
    against: (c, move) => move.piece === 'q' && move.captured === 'q',
    serves(c, move) {
      if (move.piece === 'r' && ['d', 'e'].includes(move.to[0]) && move.from[0] !== move.to[0] && !c.on('w', move.to[0]).length) return 'file';
      if (threatens(move)) return 'tempo';
      if (!move.captured && castles(c.fen) && !castles(move.after)) return 'castling';
      return breaks(move) && ['c', 'd', 'e', 'f'].includes(move.to[0]) ? 'open' : null;
    },
  },
  {
    id: 'ahead', name: 'Ahead in material: trade pieces, keep pawns', range: [200, 5000], until: 80,
    when: c => c.lead >= 3 ? { lead: c.lead } : null,
    teach: x => ({
      board: `You are ${x.lead} points ahead in material.`,
      why: 'Every even trade makes your extra material count for more: two pieces against one is a bigger advantage than six against five. Black wants the opposite: keep pieces on and make the position messy.',
      plan: 'Offer even trades of pieces, keep your king safe, and keep your pawns: in the endgame one of them becomes a queen.',
      mistake: 'hunting for more material while your king or a loose piece is in danger. You already have enough to win.',
      model: 'José Raúl Capablanca was famous for this: a small advantage, simple trades, and a won endgame.',
    }),
    links: {
      trade: () => 'an even trade, and with fewer pieces left your extra material counts for more',
      safe: () => 'your king goes to safety first, so your extra material can decide the game',
    },
    serves: (c, move) => trades(move) ? 'trade' : /[kq]/.test(move.flags) ? 'safe' : null,
  },
  {
    id: 'opposite-castling', name: 'Kings on opposite sides: the pawn race', range: playable, until: 35,
    when: c => c.queens && c.side('w') && c.side('b') && c.side('w') !== c.side('b') ? { side: c.side('b'), king: c.king('b'), yours: c.king('w') } : null,
    teach: x => ({
      board: `Your king is on ${x.yours} and Black’s is on ${x.king}, on opposite sides of the board.`,
      why: `You can push the pawns on the ${x.side}side without exposing your own king, and Black can do the same against yours. Whoever opens a line to the king first usually wins.`,
      plan: `Push your ${x.side === 'queen' ? 'a-, b- or c-' : 'g- or h-'}pawn at Black’s king to open a file, and bring your rooks behind it.`,
      mistake: 'spending moves on defence or on a pawn that does not matter. In a race, count moves.',
      model: 'Anatoly Karpov against Viktor Korchnoi (Moscow, 1974, second match game). Karpov pushed the h-pawn at once, even giving it up to open the file.',
    }),
    links: {
      storm: () => 'the pawn goes at Black’s king, to open a line before Black opens one to yours',
      attack: () => 'another piece joins the attack on Black’s king',
    },
    serves(c, move) {
      const near = move.piece === 'p' && Math.abs(f(move.to) - f(c.king('b'))) <= 2 && r(move.to) >= 4;
      return near ? 'storm' : aimsAtKing(c, move) ? 'attack' : null;
    },
  },
  {
    id: 'your-isolated-pawn', name: 'Playing with an isolated queen’s pawn', range: playable, until: 30,
    when: c => c.at('d4', 'w', 'p') && c.on('w', 'd').length === 1 && !c.on('w', 'c').length && !c.on('w', 'e').length && !c.on('b', 'd').length
      && c.queens && c.minors('w').length >= 3 ? { e5: !c.board.get('e5') && knightFor(c, 'e5') } : null,
    teach: x => ({
      board: 'Your pawn on d4 is isolated: you have no pawn on the c- or e-file to protect it.',
      why: 'It gives you space, two open lines for your rooks and the e5 square for a knight. The price is a pawn that only pieces can guard. So you want activity now; Black wants to trade pieces, put one on d5 in front of the pawn, and win it in the endgame.',
      plan: `${x.e5 ? `Your knight on ${x.e5.square === 'e5' ? 'e5 is already where it belongs' : `${x.e5.square} can go to e5`}. Aim` : 'Aim'} your pieces at Black’s king, and watch for the moment when pushing d4 to d5 opens the position for them.`,
      mistake: 'trading pieces without a reason. With every trade the attack gets weaker and the pawn gets weaker too.',
      model: 'Mikhail Botvinnik against Milan Vidmar (Nottingham, 1936). A knight on e5 led the attack, and it broke through on f7.',
    }),
    links: {
      knight: () => 'e5 is the knight’s best square in isolated-pawn positions, and the d4 pawn supports it there',
      push: () => 'the push to d5 rids you of the isolated pawn and opens lines for your pieces',
      attack: () => 'with the isolated pawn you want pieces aimed at Black’s king, not trades',
      file: () => 'the isolated pawn leaves you open lines, and a rook belongs on one',
    },
    against: (c, move) => trades(move),
    serves(c, move) {
      if (move.piece === 'n' && move.to === 'e5') return 'knight';
      if (move.piece === 'p' && move.from === 'd4' && move.to === 'd5') return 'push';
      if (move.piece === 'r' && ['c', 'e'].includes(move.to[0]) && move.from[0] !== move.to[0]) return 'file';
      return !move.captured && aimsAtKing(c, move) ? 'attack' : null;
    },
  },
  {
    id: 'their-isolated-pawn', name: 'Playing against an isolated queen’s pawn', range: playable, until: 40,
    when: c => c.at('d5', 'b', 'p') && c.on('b', 'd').length === 1 && !c.on('b', 'c').length && !c.on('b', 'e').length && !c.on('w', 'd').length
      ? { empty: !c.board.get('d4'), knight: c.at('d4', 'w', 'n') } : null,
    teach: x => ({
      board: 'Black’s pawn on d5 is isolated: no Black pawn can protect it, and none can chase a piece away from d4, the square in front of it.',
      why: 'Black’s pieces are active for now, and Black wants to use that or push the pawn to d4 and be rid of it. If you stop the pawn and trade pieces, only the weakness is left.',
      plan: `${x.knight ? 'Keep your knight on d4' : 'Put a piece on d4, best of all a knight'}, trade the minor pieces, then line up your queen and rooks against d5.`,
      mistake: 'attacking the pawn before stopping it. First block it, then surround it.',
      model: 'Anatoly Karpov against Boris Spassky (Montreal, 1979). Karpov lined up his queen and rooks on the d-file, and the pawn fell.',
    }),
    links: {
      block: () => 'a piece on d4 stops the isolated pawn for good, and no Black pawn can drive it away',
      trade: () => 'against an isolated pawn every trade helps: fewer Black pieces are left to guard it',
      press: () => 'one more piece bears on the isolated pawn on d5',
    },
    serves(c, move) {
      if (move.to === 'd4' && ['n', 'b', 'q'].includes(move.piece) && !move.captured) return 'block';
      if (trades(move)) return 'trade';
      return newlyHits(move, 'd5') || (heavy(move) && move.to[0] === 'd' && move.from[0] !== 'd') ? 'press' : null;
    },
  },
  {
    id: 'hanging-pawns', name: 'Playing against hanging pawns', range: playable, until: 40,
    when: c => c.at('c5', 'b', 'p') && c.at('d5', 'b', 'p') && !c.on('b', 'b').length && !c.on('b', 'e').length && c.on('b', 'c').length === 1 && c.on('b', 'd').length === 1
      && !c.on('w', 'c').length && !c.on('w', 'd').length ? {} : null,
    teach: () => ({
      board: 'Black’s pawns on c5 and d5 stand side by side with no pawn next to them to help: “hanging pawns”.',
      why: 'Side by side they control the centre. But if one of them has to move, the other loses its support and the square in front becomes yours.',
      plan: 'Attack both with rooks on the c- and d-files, until one has to step forward or is taken. Then settle a piece in front of them.',
      mistake: 'letting Black push d5 to d4 at a good moment, when the pieces behind it come alive. Keep d4 covered.',
      model: 'Bobby Fischer against Boris Spassky (Reykjavik, 1972, sixth match game). Fischer’s pressure made the pawns stiff, and he then attacked on the other side.',
    }),
    links: {
      press: () => 'it adds pressure on the hanging pawns, so one of them may have to move',
      hit: () => 'your pawn challenges the hanging pawns, so one of them must give way',
    },
    serves(c, move) {
      if (breaks(move) && ['b', 'c', 'd', 'e'].includes(move.to[0])) return 'hit';
      return ['c5', 'd5'].some(sq => newlyHits(move, sq)) || (heavy(move) && ['c', 'd'].includes(move.to[0]) && move.from[0] !== move.to[0]) ? 'press' : null;
    },
  },
  {
    id: 'minority-attack', name: 'The minority attack', range: playable, until: 35,
    when: c => c.at('d4', 'w', 'p') && c.at('d5', 'b', 'p') && !c.on('w', 'c').length && c.on('w', 'e').length === 1 && !c.on('b', 'e').length
      && c.on('b', 'c').some(p => ['c6', 'c7'].includes(p.square)) && c.on('b', 'b').length && c.on('b', 'a').length && c.on('w', 'a').length && c.on('w', 'b').length ? {} : null,
    teach: () => ({
      board: 'The c-file is half-open for you and the e-file is half-open for Black. On the queenside your two pawns face three.',
      why: 'You can use fewer pawns to damage more: push the b-pawn to b5 and exchange it on c6, and Black is left with a weak pawn on the file your rooks already look down. Black’s chances are on the e-file and against your king.',
      plan: 'Prepare b4 and b5 with a rook on b1, then press on c6 down the c-file.',
      mistake: 'pushing the pawns and forgetting your king. Watch the e4 square and Black’s pieces on the kingside.',
      model: 'Larry Evans against Haakon Opsahl (Dubrovnik, 1950), a textbook example of the plan.',
    }),
    links: {
      push: () => 'the b-pawn is the spearhead of the minority attack',
      rook: () => 'the rook goes behind the b-pawn and supports its advance',
    },
    serves(c, move) {
      if (move.piece === 'p' && move.from[0] === 'b' && r(move.to) >= 4) return 'push';
      return move.piece === 'r' && move.to[0] === 'b' && move.from[0] !== 'b' ? 'rook' : null;
    },
  },
  {
    id: 'e-file', name: 'Your e-file against Black’s c-file', range: playable, until: 35,
    when: c => c.at('d4', 'w', 'p') && c.at('d5', 'b', 'p') && !c.on('w', 'e').length && c.on('w', 'c').length === 1 && !c.on('b', 'c').length && c.on('b', 'e').length === 1
      && c.side('w') === 'king' ? { e5: !c.board.get('e5') && knightFor(c, 'e5'), castled: c.side('b') === 'king' } : null,
    teach: x => ({
      board: 'The e-file is half-open for you, the c-file for Black, and the pawns on d4 and d5 block each other.',
      why: `Each side plays where its file is. Yours leads to e5, the square your d4 pawn guards${x.castled ? ', close to Black’s king' : ''}. Black will use the c-file and push the b-pawn to weaken your pawn on c3.`,
      plan: `${x.e5 ? `${x.e5.square === 'e5' ? 'Keep the knight on e5' : `Bring the knight from ${x.e5.square} to e5`}, put` : 'Put'} a rook on e1, and point your other pieces at the kingside.`,
      mistake: 'answering every queenside move there. Black’s play on that side is slow; yours on the kingside can be faster.',
      model: 'Bobby Fischer against Tigran Petrosian (Belgrade, 1970). Fischer brought a knight to e5 from this structure, later opened the kingside, and won.',
    }),
    links: {
      knight: () => 'e5 is the key square here: your d4 pawn supports the knight, and it looks at f7',
      file: () => 'the half-open e-file is yours, and the rook backs up everything you put on e5',
      attack: () => 'the kingside is your side of the board here, and one more piece now points at it',
    },
    serves(c, move) {
      if (move.piece === 'n' && move.to === 'e5') return 'knight';
      if (move.piece === 'r' && move.to[0] === 'e' && move.from[0] !== 'e') return 'file';
      return c.side('b') === 'king' && !move.captured && aimsAtKing(c, move) ? 'attack' : null;
    },
  },
  {
    id: 'pawn-on-e5', name: 'A pawn on e5 points at the kingside', range: playable, until: 35,
    when: c => c.at('e5', 'w', 'p') && c.at('e6', 'b', 'p') && !c.on('b', 'd').some(p => p.square === 'd6') && c.side('b') === 'king' && c.side('w') === 'king' && c.queens
      ? { d4: c.at('d4', 'w', 'p'), knight: c.of('w', 'n')[0]?.square } : null,
    teach: x => ({
      board: 'Your pawn on e5 takes f6 away from Black’s knights, so Black’s king has fewer defenders near it.',
      why: `The pawn gives you room on the kingside, and that is where you should play. Black will look for play on the queenside and try to break your pawn down with …c5 or …f6${x.d4 ? ', at its base on d4 or at its head' : ''}.`,
      plan: 'Keep e5 well protected, bring your pieces over to the kingside behind it, and use the h-pawn to loosen the pawns in front of Black’s king.',
      mistake: 'losing the e5 pawn or trading it for nothing. Without it the attack has no base.',
      model: 'Bobby Fischer against Lhamsuren Myagmarsuren (Sousse, 1967). In a King’s Indian Attack he let Black push on the queenside, brought everything to the kingside, and finished with a mating attack.',
    }),
    links: {
      pawn: () => 'a kingside pawn joins the play on the side where your e5 pawn gives you room',
      attack: () => 'another piece comes to the kingside, behind the pawn on e5',
      guard: () => 'it protects the pawn on e5, the base of your play',
    },
    serves(c, move) {
      if (move.piece === 'p' && ['g', 'h', 'f'].includes(move.to[0]) && r(move.to) >= 4 && !move.captured) return 'pawn';
      if (aimsAtKing(c, move)) return 'attack';
      return !move.captured && newlyHits(move, 'e5') ? 'guard' : null;
    },
  },
  {
    id: 'outpost', name: 'A home for your knight', range: playable, until: 40,
    when(c) {
      const square = ['d5', 'e5', 'c5', 'f5', 'd6', 'e6', 'c6', 'f6'].find(sq => isOutpost(c.board, sq) && (!c.board.get(sq) || c.at(sq, 'w', 'n')) && knightFor(c, sq));
      return square ? { square, there: c.at(square, 'w', 'n'), from: knightFor(c, square).square } : null;
    },
    teach: x => ({
      board: `${x.square} is an outpost: a square in Black’s half that your pawn guards and no Black pawn can ever attack.`,
      why: 'A knight works at short range, so it needs a forward square where it cannot be chased. On an outpost it ties Black’s pieces down for the rest of the game, and Black often has to give up a bishop or more to remove it.',
      plan: x.there ? `Keep your knight on ${x.square}, and trade off the Black pieces that could capture it.` : `Bring your knight from ${x.from} to ${x.square}, and trade off the Black pieces that guard that square.`,
      mistake: `exchanging the pawn that guards ${x.square}, or moving the knight away again without a reason.`,
      model: 'Vasily Smyslov against Iosif Rudakovsky (Moscow, 1945). Smyslov traded the pieces that guarded d5, put his knight there, and the game was decided.',
    }),
    links: {
      knight: x => `the knight reaches ${x.square}, where no Black pawn can ever attack it`,
      clear: x => `it removes a Black piece that could have fought for ${x.square}`,
    },
    serves(c, move, x) {
      if (move.piece === 'n' && move.to === x.square) return 'knight';
      return trades(move) && c.board.attackers(x.square, 'b').includes(move.to) ? 'clear' : null;
    },
  },
  {
    id: 'two-bishops', name: 'The two bishops', range: playable, until: 45,
    when: c => c.of('w', 'b').length === 2 && c.of('b', 'b').length < 2 && c.minors('b').length >= 2 && c.open.length >= 1 && c.pieces.filter(p => p.type === 'p').length <= 14
      ? { knights: c.of('b', 'n').length } : null,
    teach: x => ({
      board: `You have both bishops and Black does not${x.knights ? `: Black has ${x.knights === 2 ? 'two knights' : 'a knight'} instead` : ''}.`,
      why: 'Together they cover the squares of both colours, and in an open position they reach the whole board. Knights need fixed squares to stand on, so Black wants the pawns blocked.',
      plan: 'Open the position with pawn exchanges, and use your pawns to take the good squares away from Black’s knights.',
      mistake: 'giving up one of the bishops for a knight without getting something for it.',
      model: 'Wilhelm Steinitz, the first world champion, showed the method: against Berthold Englisch (London, 1883) his pawns took the knight’s squares one by one while his bishops ruled the board.',
    }),
    links: {
      open: () => 'exchanging pawns opens lines, and open lines are what your two bishops need',
      keep: () => 'it keeps your pair of bishops together',
      deny: () => 'the pawn takes squares away from Black’s knight, which is how two bishops beat it',
    },
    against: (c, move) => move.piece === 'b' && move.captured === 'n',
    serves(c, move) {
      if (breaks(move)) return 'open';
      if (move.piece === 'b' && !move.captured && c.board.attackers(move.from, 'b').some(sq => c.board.get(sq).type === 'n')) return 'keep';
      if (move.piece !== 'p' || move.captured) return null;
      const covers = [-1, 1].map(df => files[f(move.to) + df] && files[f(move.to) + df] + (r(move.to) + 1)).filter(Boolean);
      return c.of('b', 'n').some(n => covers.some(sq => Math.abs(f(n.square) - f(sq)) * Math.abs(r(n.square) - r(sq)) === 2 || n.square === sq)) ? 'deny' : null;
    },
  },
  {
    id: 'open-file', name: 'Taking over an open file', range: playable, until: 45,
    when(c) {
      if (!c.of('w', 'r').length || !c.side('w')) return null;
      const file = c.open.find(x => ['d', 'e', 'c', 'f', 'b'].includes(x)) ?? c.open[0];
      if (!file) return null;
      const mine = c.of('w', 'r').some(p => p.square[0] === file), theirs = ['r', 'q'].some(t => c.of('b', t).some(p => p.square[0] === file));
      return { file, mine, theirs };
    },
    teach: x => ({
      board: `The ${x.file}-file is open: no pawns stand on it.${x.mine ? ' Your rook is already there.' : ''}${x.theirs ? ' Black has a piece on it too, so it is still being fought over.' : ''}`,
      why: 'A file is a road into Black’s position. Its goal is the seventh rank: a rook there attacks the pawns from the side and shuts in the king.',
      plan: `${x.mine ? 'Put a second heavy piece behind your rook' : `Put a rook on the ${x.file}-file, then a second one behind it`}, and look for a way to the seventh rank.`,
      mistake: 'leaving the file to Black, or trading your only rook on it when Black’s other rook can take over.',
      model: 'Alexander Alekhine against Aron Nimzowitsch (San Remo, 1930). Alekhine lined up both rooks and the queen on the c-file, and Black ran out of useful moves.',
    }),
    links: {
      take: x => `your rook takes the open ${x.file}-file`,
      double: x => `a second heavy piece on the ${x.file}-file decides who owns it`,
      seventh: () => 'the seventh rank is where an open file is meant to lead',
    },
    serves(c, move, x) {
      if (!heavy(move)) return null;
      if (move.piece === 'r' && r(move.to) === 7 && r(move.from) !== 7) return 'seventh';
      if (move.to[0] !== x.file || move.from[0] === x.file) return null;
      return x.mine ? 'double' : move.piece === 'r' ? 'take' : null;
    },
  },
  {
    id: 'weak-pawn', name: 'A weak pawn: stop it, block it, win it', range: playable, until: 45,
    when(c) {
      // A pawn on a file where your rooks can reach it, or one that a piece already attacks.
      const weak = weakPawns(c.board, 'b').find(p => p.kind !== 'doubled' && ['b', 'c', 'd', 'e', 'f'].includes(p.square[0]) && r(p.square) <= 6 && !c.on('w', p.square[0]).length);
      return weak ? { ...weak, stop: weak.square[0] + (r(weak.square) - 1) } : null;
    },
    teach: x => ({
      board: `Black’s pawn on ${x.square} is ${x.kind}: no other Black pawn can protect it.`,
      why: 'A pawn like this does not go away. Black’s pieces have to guard it, and pieces that guard a pawn do nothing else. Black would like to push it or trade it off.',
      plan: `Aron Nimzowitsch gave the order: first restrain the pawn, then block it, then destroy it. So control ${x.stop}, the square in front of it, and then attack it with more pieces than Black can defend it with.`,
      mistake: 'attacking it with one piece only. One attacker is met by one defender; the second and third make the difference.',
      model: null,
    }),
    links: {
      hit: x => `one more piece attacks the weak pawn on ${x.square}`,
      block: x => `it takes the square in front of the weak pawn on ${x.square}, so the pawn cannot run away`,
    },
    serves(c, move, x) {
      if (move.to === x.stop && move.piece !== 'p') return 'block';
      return move.piece !== 'k' && (newlyHits(move, x.square) || (heavy(move) && move.to[0] === x.square[0] && move.from[0] !== move.to[0])) ? 'hit' : null;
    },
  },
  {
    id: 'space', name: 'More space: keep the pieces on', range: playable, until: 40,
    when(c) {
      const far = c.pawns('w').filter(p => r(p.square) >= 5 && ['c', 'd', 'e'].includes(p.square[0]) && c.board.attackers(p.square, 'w').some(sq => c.board.get(sq).type === 'p'));
      return far.length && c.pawns('b').every(p => r(p.square) >= 5) && c.minors('b').length >= 3 && c.minors('w').length >= 3 ? { pawn: far[0].square } : null;
    },
    teach: x => ({
      board: `Your pawn on ${x.pawn} is protected and deep in Black’s half, so you have more room than Black.`,
      why: 'Black’s pieces have few squares and get in each other’s way. Every trade gives Black room to breathe, so Black wants trades and you do not.',
      plan: 'Keep the pieces on, improve them without hurry, and open the position on the side where your pieces are better placed.',
      mistake: 'trading pieces just because you can.',
      model: 'Anatoly Karpov against Wolfgang Unzicker (Nice, 1974). Karpov even put a bishop on a7, just to stop Black trading rooks on the open a-file.',
    }),
    links: {
      advance: () => 'it takes still more room from pieces that already have little',
      keep: () => 'it avoids a trade, and trades would give Black’s cramped pieces room',
    },
    against: (c, move) => trades(move),
    serves(c, move) {
      if (move.piece === 'p' && !move.captured && r(move.to) >= 5) return 'advance';
      return ['n', 'b'].includes(move.piece) && !move.captured && c.board.attackers(move.from, 'b').some(sq => values[c.board.get(sq).type] === 3)
        && !new Chess(move.after).attackers(move.to, 'b').some(sq => values[c.board.get(sq)?.type] === 3) ? 'keep' : null;
    },
  },
  {
    id: 'worst-piece', name: 'No plan? Improve your worst piece', range: playable, until: 40, from: 11, exact: true,
    when(c) {
      const reach = [...c.minors('w'), ...c.of('w', 'r')].map(p => ({ ...p, moves: c.board.moves({ square: p.square }).length })).sort((a, b) => a.moves - b.moves || values[b.type] - values[a.type]);
      const worst = reach[0];
      return worst && worst.moves <= 2 && c.side('w') ? { square: worst.square, type: worst.type, moves: worst.moves } : null;
    },
    teach: x => ({
      board: `Nothing is forced here, and your ${pieceNames[x.type]} on ${x.square} has ${x.moves ? `only ${x.moves} ${x.moves === 1 ? 'move' : 'moves'}` : 'no moves at all'}.`,
      why: 'When there is no threat to make or meet, the side whose pieces all work has the better game. Helping the piece that does least gains more than moving a good one again.',
      plan: `Ask of each piece what it is doing, find the one that does least, and picture the square it would like. Here that is your ${pieceNames[x.type]} on ${x.square}: move it, or move what is in its way.`,
      mistake: 'making a move that merely does no harm. A quiet move should improve something.',
      model: null, source: 'The rule is named after Vladimir Makogonov, a coach who taught Vasily Smyslov and the young Garry Kasparov.',
    }),
    links: { improve: x => `it puts your least active piece, the ${pieceNames[x.type]} on ${x.square}, to work` },
    serves: (c, move, x) => move.from === x.square ? 'improve' : null,
  },
];

// Whether Black could castle here if it were Black's move now.
function castles(fen) {
  try { return new Chess(withTurn(fen, 'b')).moves({ verbose: true }).some(m => m.flags.includes('k') || m.flags.includes('q')); } catch { return false; }
}

export const middlegameIds = lessons.map(lesson => lesson.id);
export const lessonName = id => lessons.find(lesson => lesson.id === id)?.name ?? '';

// The lessons whose picture is on this board, most urgent or specific first.
export function lessonsOn(fen) {
  const c = read(fen);
  if (c.number < firstMove || endgame(c)) return [];
  return lessons.filter(lesson => c.number <= lesson.until && c.number >= (lesson.from ?? 0)).map(lesson => ({ lesson, facts: lesson.when(c), c })).filter(entry => entry.facts);
}

// How a White move belongs to a lesson on this board: the kind of link, or null.
export function servedBy(fen, move, id) {
  const entry = lessonsOn(fen).find(e => e.lesson.id === id);
  return entry ? entry.lesson.serves(entry.c, move, entry.facts) : null;
}

// What the player has already been taught this game, as the browser sends it: "outpost@24" for a lesson given after 24
// half-moves, "outpost:knight@28" for a link already made, "plan-over@18" for the end of the opening plan.
export function taughtList(value) {
  return (Array.isArray(value) ? value : []).slice(0, 60).flatMap(entry => {
    const m = typeof entry === 'string' && entry.length <= 60 && entry.match(/^([a-z0-9-]+)(?::([a-z]+))?@(\d{1,3})$/);
    return m && (m[1] === 'plan-over' || middlegameIds.includes(m[1])) ? [{ key: m[2] ? `${m[1]}:${m[2]}` : m[1], id: m[1], kind: m[2] ?? null, at: Number(m[3]) }] : [];
  });
}

// Whether one of the engine's good lines carries the lesson's plan out within White's next three moves.
function engineAgrees(fen, variations, entry) {
  const top = scoreValue(variations[0].score);
  return variations.some(v => {
    if (!v.steps?.length || top - scoreValue(v.score) > good) return false;
    const game = new Chess(fen);
    for (const [i, step] of v.steps.slice(0, 6).entries()) {
      const before = game.fen();
      let move;
      try { move = game.move(step.san); } catch { return false; }
      if (i % 2) continue;
      const c = read(before), facts = entry.lesson.when(c);
      if (facts && entry.lesson.serves(c, move, facts)) return true;
    }
    return false;
  });
}

// The middlegame teaching for this turn. `previous` is the position before your last move, `now` the engine's analysis,
// `planned` the move the tutor has in mind (SAN), `taught` the parsed taughtList, `ply` the half-moves played so far.
// `quiet` is false while something urgent is on the board: then nothing new is taught, and nothing is linked.
// `planGoesOn` is true while the opening plan still gives the move: a new lesson then has to fit that move.
// Returns { lesson, link, taught }: the new lesson as text, or one sentence linking the planned move to an earlier
// lesson, and the entries to remember.
export function middlegame({ fen, previous, now, planned, taught = [], ply, quiet = true, planGoesOn = false }) {
  const none = { lesson: null, link: null, taught: [] };
  const best = now?.variations?.[0];
  if (!quiet || !best?.steps?.length || best.score.type === 'mate') return none;
  const cp = scoreValue(best.score);
  const on = lessonsOn(fen).filter(({ lesson }) => cp >= lesson.range[0] && cp <= lesson.range[1]);
  const given = taught.filter(entry => !entry.kind && entry.id !== 'plan-over');
  const has = key => taught.some(entry => entry.key === key);

  let move = null;
  try { move = new Chess(fen).move(planned ?? best.steps[0].san); } catch { /* No link without a legal move. */ }

  // A move that belongs to a lesson already given: say so, once for each way it does.
  if (move) for (const { lesson, facts, c } of on) {
    if (!has(lesson.id)) continue;
    const kind = lesson.serves(c, move, facts);
    if (kind && !has(`${lesson.id}:${kind}`)) return { lesson: null, link: `That move fits your middlegame idea, “${lesson.name}”: ${lesson.links[kind](facts)}.`, taught: [`${lesson.id}:${kind}@${ply}`] };
  }

  // A new lesson: not too many in one game, and not right after another.
  if (given.length >= most || given.some(entry => ply - entry.at < gap)) return none;
  const before = previous ? new Set(lessonsOn(previous).map(entry => entry.lesson.id)) : new Set();
  for (const entry of on) {
    const { lesson, facts, c } = entry;
    if (has(lesson.id) || !before.has(lesson.id) || !engineAgrees(fen, now.variations, entry)) continue;
    const kind = move && lesson.serves(c, move, facts);
    if ((planGoesOn || lesson.exact) && !kind) continue;
    if (move && lesson.against?.(c, move)) continue;
    const t = lesson.teach(facts);
    const text = [`Middlegame idea: ${lesson.name}`, `• On the board: ${t.board}`, `• Why it matters: ${t.why}`, `• Your plan: ${t.plan}`, `• Avoid: ${t.mistake}`,
      t.model ? `• Model game: ${t.model}` : t.source ? `• Where it comes from: ${t.source}` : ''].filter(Boolean).join('\n');
    return { lesson: text, link: null, taught: [`${lesson.id}@${ply}`] };
  }
  return none;
}

// How the game used its middlegame lessons, for the game review. `sound(move)` says whether a White move was good.
// For each lesson given: the moves of yours that carried it out afterwards, or what to look for next time.
export function middlegameReview(moves, taught, startFen, sound = () => true) {
  const given = taught.filter(entry => !entry.kind && entry.id !== 'plan-over');
  if (!given.length) return '';
  const game = new Chess(startFen);
  const used = new Map(given.map(entry => [entry.id, []]));
  for (const [ply, san] of moves.entries()) {
    const fen = game.fen();
    let move;
    try { move = game.move(san); } catch { break; }
    if (move.color !== 'w' || !sound(move)) continue;
    for (const entry of given) if (ply >= entry.at && servedBy(fen, move, entry.id)) used.get(entry.id).push(`${fen.split(' ')[5]}.${move.san}`);
  }
  const lines = given.map(({ id }) => {
    const lesson = lessons.find(l => l.id === id), played = used.get(id);
    return played.length ? `• ${lesson.name}: you put it into practice with ${list(played.slice(0, 4))}.`
      : `• ${lesson.name}: it came up, but none of your moves used it. Next time you see such a position, try the plan.`;
  });
  return `Middlegame ideas in this game:\n${lines.join('\n')}`;
}
