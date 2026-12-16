// Regressions from the app's feedback inbox (Nov–Dec 2026): comments that stated a fact without advice or a why.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { generalPlan } from '../lib/coach.mjs';
import { Chess } from 'chess.js';
import { replyCount } from '../lib/hints.mjs';
import { lessonFor } from '../lib/lesson.mjs';
import { stopEngine } from '../lib/engine.mjs';
import { classicalAvailable, stopClassical } from '../lib/positional.mjs';

after(() => { stopEngine(); stopClassical(); });
const turn = async moves => (await lessonFor({ mode: 'turn', moves: moves.split(' ') })).lesson.explanation;
const hint = async moves => (await lessonFor({ mode: 'hint', moves: moves.split(' '), level: 3 }, undefined, { allLevels: true })).levels.join('\n');

test("a threat comment says how to meet it and why, not only what Black threatens", async () => {
  const text = await turn('d4 g6 e3 Bg7 Nf3 d6 Nc3 Nc6 Bd3 Bd7 h3 Nf6 g4 O-O O-O e5 d5 Nb4');
  assert.match(text, /Black threatens Nbxd5, winning your pawn on d5/);
  assert.match(text, /(best answer|do not have to defend).*Why:/);
});

test("a threat to a loose pawn is weighed against a stronger move", async () => {
  const text = await turn('d4 d5 e3 Nf6 Nc3 e6 Nf3 c5 Bd3 Nc6 O-O cxd4 exd4 Bd6 Re1 O-O a3 Bc7 Bd2 Re8 h3 e5 dxe5 Nxe5 Nxe5 Bxe5 Bg5 Qd6 Nb5 Qc6');
  assert.match(text, /Why:/);
});

test("a trade note goes on to the next step and the file it opened", async () => {
  const text = await turn('d4 c6 e4 d5 Nc3 dxe4 Nxe4 Nf6 f3 Bf5 Nxf6+ exf6');
  assert.match(text, /an even trade\. .*e-file/);
  assert.match(text, /Why:/);
});

test("an even queen trade while well ahead is not called a blunder", async () => {
  const text = await turn('d4 d5 e3 Nf6 Nf3 Nc6 Nc3 Bg4 h3 Bh5 g4 Bg6 Bb5 a6 Bxc6+ bxc6 Ne5 Qd6 f4 Be4 O-O h6 Nxe4 Nxe4 c4 h5 g5 Ng3 Rf3 h4 Qb3 Rb8 Qxb8+ Qd8 Qxd8+ Kxd8');
  assert.match(text, /you are ahead in material/);
  assert.doesNotMatch(text, /blunder/);
});

test("playing the engine\u2019s own move is not reported as missing a stronger one", async () => {
  const text = await turn('d4 c6 e4 d5 Nc3 dxe4 Nxe4 Nf6 f3 Bf5 Nxf6+ exf6 Ne2 Bd6 Ng3 Bg6 Bd3 Bxd3 Qxd3 O-O O-O Qc7 f4 Rd8 c4 c5 d5 Na6 b3 Nb4 Qc3 Re8 a3 Na6 Nh5 Re4 Qg3 g6 Nxf6+ Kg7 Nxe4 Re8 Qc3+ Kf8 Re1 Re6 Qh8+ Ke7');
  assert.match(text, /rook on e6: your pawn on d5 attacks it/);
  assert.doesNotMatch(text, /missed a stronger move/);
});

test("a quiet better move comes with what it prepares", async () => {
  const text = await turn('d4 h6 e3 a6 Nc3 e6 Nf3 Be7 e4 d5 Bd3 Nf6 e5 Nfd7 a3 O-O O-O f5');
  assert.match(text, /Ne2 was stronger: it /);
  assert.match(text, /let Black play c5/);
});

test("a rook move to a file your rook already holds is doubling, not taking the file", async () => {
  const text = await turn('d4 d5 e3 Nc6 Nf3 Bg4 h3 Bxf3 Qxf3 Qd6 Nc3 e6 Bd3 Nf6 e4 dxe4 Nxe4 Nxe4 Qxe4 Qb4+ c3 Qd6 O-O Be7 Bf4 Qd5 Rfe1 Qxe4 Bxe4 Bd6 Be3 O-O b4 a6 a3 f6 d5 exd5 Bxd5+ Kh8 Rad1 Be5 Rd3 Rad8 Bc5 Rfe8');
  assert.match(text, /second rook/);
  assert.doesNotMatch(text, /a rook there would have more scope/);
});

test("centre advice names the pawn and says what the fourth rank is", async () => {
  const text = await turn('d4 c6 e4 d5 Nc3 dxe4 Nxe4 Nf6 f3 Bf5 Nxf6+ exf6 Ne2 Bd6 Ng3 Bg6 Bd3 Bxd3 Qxd3 O-O O-O Qc7 f4 Rd8');
  assert.match(text, /your c-pawn/);
  assert.match(text, /fourth rank \(row\)/);
});

test("a square a pawn already covers is not one to take away", async () => {
  const text = await turn('d4 g6 e3 Bg7 Nf3 d6 Nc3 Nc6 Bd3 Bd7 h3 Nf6 g4 O-O');
  assert.doesNotMatch(text, /f5 square away/);
});

test("a threat idea names the piece that can make it", async () => {
  const text = await turn('d4 d5 Nc3 Nf6 Be3 Bf5 Nf3 e6 a3 c5 Bf4 Nc6 e3 cxd4 exd4 Ne4 Nxe4 dxe4 Nd2 Nxd4 c3 Nc6');
  assert.match(text, /your queen on d1 can attack it/);
});

test("a tactic named in a turn comment is defined", async () => {
  const text = await turn('d4 d5 e3 Nf6 Nf3 Nc6 Nc3 Bg4 h3 Bh5 g4 Bg6 Bb5 a6 Bxc6+ bxc6 Ne5 Qd6 f4 Be4 O-O h6 Nxe4 Nxe4 c4 h5 g5 Ng3 Rf3 h4 Qb3 Rb8');
  assert.match(text, /A skewer is /);
});

test("a move that pins the attacker is not called a defender, and a simpler move is offered when ahead", async () => {
  const text = await hint('d4 e6 Nc3 f5 e4 Nc6 Nf3 Bb4 e5 b6 Qd2 Bb7 a3 Bxc3 bxc3 Nce7 Bd3 Bxf3 gxf3 Nh6 Rg1 O-O Qxh6 Ng6');
  assert.match(text, /pins Black’s pawn on g7 to its king/);
  assert.match(text, /Simpler: /);
  assert.doesNotMatch(text, /defends your queen/);
});

test("a trade answer to a threat says why it beats a retreat", async () => {
  const text = await hint('d4 g6 e4 Bg7 Nf3 Nf6 Nc3 O-O Bd3 Ne8 O-O f5 exf5 gxf5 Re1 e6 d5 Qf6 dxe6 dxe6 Bg5 Qg6 Qe2 Bf6');
  assert.match(text, /Why trade rather than retreat/);
});

test("a quiet knight move says what it prepares", async () => {
  const text = await hint('d4 h6 e3 a6 Nc3 e6 Nf3 Be7 e4 d5 Bd3 Nf6 e5 Nfd7');
  assert.match(text, /Ne2 (heads for|makes room)/);
});

test("a capture that removes a defender shows what it wins later", async () => {
  const text = await hint('d4 d5 e3 Nf6 Nc3 e6 Nf3 c5 Bd3 Nc6 O-O cxd4 exd4 Bd6 Re1 O-O a3 Bc7 Bd2 Re8 h3 e5 dxe5 Nxe5 Nxe5 Bxe5 Bg5 Qd6');
  assert.match(text, /was guarding d5/);
});

test("a pawn move next to your own pieces supports them rather than controls their squares", async () => {
  const text = await hint('d4 h6 e3 a6 Nc3 e6 Nf3 Be7 e4 d5 Bd3 Nf6 e5 Nfd7 a3 O-O O-O f5 Ne2 b6 Nf4 Nc5 dxc5 Nd7 Nxe6 Qe8 Nxf8 Nxf8 c6 Bc5 b4 Be7 Nd4 Qf7 h4 Bxh4 f4 b5');
  assert.doesNotMatch(text, /controls d4/);
});
// The repeated plan is found with the locally built classical engine (.engines/, not in git), so CI skips this.
test('plan advice that repeats last turn’s idea says why it repeats', { skip: !classicalAvailable() && 'needs the classical engine in .engines/' }, async () => {
  const text = await turn('d4 g6 e3 Bg7 Nf3 d6 Nc3 Nc6 Bd3 Bd7 h3 Nf6');
  assert.match(text, /same (advice|idea) as last turn/);
});

test('level 1 of a retreat-or-trade hint asks about these pieces, not a checklist', async () => {
  const { levels } = await lessonFor({ mode: 'hint', moves: 'd4 g6 e4 Bg7 Nf3 Nf6 Nc3 O-O Bd3 Ne8 O-O f5 exf5 gxf5 Re1 e6 d5 Qf6 dxe6 dxe6 Bg5 Qg6 Qe2 Bf6'.split(' '), level: 1 }, undefined, { allLevels: true });
  assert.match(levels[0], /does Black’s bishop on f6 do more for Black than your bishop on g5 does for you/);
});

// Second batch (3–7 Dec 2026).
test('a pin by Black comes with what it means and how to meet it', async () => {
  const text = await turn('d4 d5 Nc3 c6 e3 Nf6 Nf3 Bg4');
  assert.match(text, /pins your knight on f3 to your queen\. A pinned piece cannot leave the diagonal without exposing the piece behind it.*The best answer attacks the bishop on g4 with your h-pawn.*Why:/);
});

test('a pawn break says who takes back, so a twice-defended pawn does not look like a losing exchange', async () => {
  const text = await turn('d4 d5 Nc3 c6 e3 Nf6 Nf3 Bg4 h3 Bxf3 Qxf3 e6 a3 Nbd7 Bd3 g6');
  assert.match(text, /If Black takes on e4, you take back with your knight on c3: a pawn for a pawn.*you are not trying to win it/);
});

test('a recapture that Black can answer by taking again counts the whole exchange', async () => {
  const text = await turn('d4 Nf6 e4 d6 Nc3 g6 Nf3 Bg7 Be3 O-O Bd3 c5 d5 e6 h3 exd5 exd5 Re8 O-O Nbd7 Qe1 Nb6 Qd2 Nbxd5');
  assert.match(text, /Black takes again with Nxd5, so count the whole exchange/);
  assert.doesNotMatch(text, /2 points ahead/);
});

test('a recapture that loses the queen is not offered', async () => {
  const text = await turn('d4 d5 Nc3 c6 e3 Nf6 Nf3 Bg4 h3 Bxf3 Qxf3 e6 a3 Nbd7 Bd3 g6 e4 dxe4 Bxe4 Bg7 O-O Nxe4 Qxe4 f5 Qxe6+ Kf8 Re1 Bf6 Bh6+ Bg7 Bg5 Bf6 Qd6+ Kg7 Bxf6+ Nxf6');
  assert.match(text, /Do not take back/);
  assert.doesNotMatch(text, /You can take back/);
});

test('a good idea says what it achieved and goes on to the next step', async () => {
  const text = await turn('d4 g6 e4 c6 Nf3 Bg7 Be3 d6 Nc3 Bg4 Bd3 Nd7 a3 Ngf6 h3 Bxf3 Qxf3 Qb6 b4 O-O-O O-O Rdf8 Rfb1 e5 d5 Qc7');
  assert.match(text, /uncovered an attack on Black’s queen on b6, so Black had to spend the move saving it.*Why/);
});

test('a double attack on two pawns says whether you must react', async () => {
  const text = await turn('d4 d5 Nc3 e6 e4 c6 Nf3 g6 Bf4 Bg7 Bd3 Ne7 O-O O-O Qe2 h6 Rad1 Qb6');
  assert.match(text, /attacks your pawn on d4 and your pawn on b2 at once\. (You do not have to react|The best answer).*Why:/);
});

test('a hint that leaves an attacked piece says why it can be left', async () => {
  const text = await hint('d4 d5 e3 e6 Nf3 Bb4+ Nc3 Bxc3+ bxc3 Nf6 c4 dxc4 Bxc4 Bd7 a4 a6 O-O Bc6 Ne5 Nbd7 Nxc6 bxc6 Ba3 Nb6');
  if (/Qf3/.test(text)) assert.match(text, /Why you can leave your bishop on c4: if Black takes it/);
});

test('a piece that makes room names the other piece where it stands now', async () => {
  const text = await hint('d4 Nf6 e3 e6 a3 c5 Nf3 cxd4 Nxd4 e5 Nf3 e4 Nd4 d5 Nc3 a6');
  assert.doesNotMatch(text, /bishop on d2/);
});

test('retreat squares are compared by the centre squares they cover', async () => {
  const text = await hint('d4 Nf6 e3 e6 a3 c5 Nf3 cxd4 Nxd4 e5');
  assert.match(text, /on f3 your knight is safe and covers the centre squares d4 and e5/);
  assert.match(text, /Which is best: the square that covers the most of the centre\. Why:/);
});

test('an activating move says what the new square does', async () => {
  const text = await hint('d4 Nf6 e3 e6 a3 c5 Nf3 cxd4 Nxd4 e5 Nf3 e4 Nd4 d5 Nc3 a6 Nce2 Bc5 Bd2 b5 h3 Nbd7 Nb3 Ba7');
  if (/Bb4/.test(text)) assert.match(text, /covers f8, so Black’s king cannot castle short/);
});

test('a quiet move that wins material through a mate threat says so', async () => {
  const text = await hint('d4 d5 e3 f6 Nf3 e5 h3 exd4 Nxd4 Bc5 a3 Ne7 b4 Bxd4 exd4 O-O Bd3 f5 O-O Rf6 Bg5 Rg6 Qh5 h6 h4 hxg5 hxg5 Kf7 Nd2 Be6 Rfe1 Nbc6 b5 Nxd4 c3 Nxb5 Bxb5 c6 Nf3 Qc7 Ne5+ Kg8 Nxg6 cxb5 Rxe6 Nxg6 Rxg6 Qxc3 Rf1 Rf8');
  assert.match(text, /mate threat.*Why:/);
});

test('giving a rook for a knight is named, with why it is worth it', async () => {
  const text = await hint('d4 d5 e3 Bf5 Nf3 e6 Nc3 f6 h3 Bd6 a3 Nc6 Bd3 Nge7 O-O g5 Re1 h5 e4 dxe4 Nxe4 Bxe4 Rxe4 Qd7 Bb5 Nf5 d5 O-O-O dxc6 bxc6 Ba6+ Kb8 Kf1 g4 Nd2 gxh3 gxh3 Bc5 Qf3 Bb6 Qb3 Nd4 Qc4 c5');
  if (/Rxd4/.test(text)) assert.match(text, /This gives your rook \(5\) for Black’s knight \(3\)\. Why it is worth it/);
});

test('candidate pieces are listed one per line', async () => {
  const text = await turn('d4 e5 Nf3 exd4 Nxd4 Nc6 e3 Nxd4 exd4 Bb4+ c3 Qe7+ Qe2 Qxe2+ Bxe2 Bd6 O-O b6 Re1 Ne7 Be3 Bb7 f3 O-O-O Nd2 h5 Nc4 Nf5');
  if (/Candidates/.test(text)) assert.match(text, /Candidates worth comparing:\n   – Your /);
});

test('a pawn break that cannot be taken back at once says how the pawn comes back', async () => {
  const text = await hint('d4 e5 Nf3 e4 Ng5 d5');
  if (/c4 challenges/.test(text)) assert.match(text, /If Black takes \(dxc4\), nothing can take back at once, but you win a pawn back with Nxe4, because/);
});

test('a pawn break that opens a file for a rook says so instead of calling it a gambit', async () => {
  const text = await turn('d4 e5 Nf3 e4 Ng5 d5 c4 h6 Nh3 dxc4 e3 Bxh3 gxh3 Qd5 b3 cxb3 Qxb3 Qxb3 axb3 Bb4+ Nd2 Bxd2+ Bxd2 Nc6 d5 Ne5 Bc3 f6 O-O-O O-O-O Rg1 g5');
  if (/Challenge Black’s pawn on g5/.test(text)) {
    assert.match(text, /the g-file opens for your rook on g1/);
    assert.doesNotMatch(text, /faster development/);
  }
});

test('an uncovered attack that Black ignored to capture says the target is still attacked', async () => {
  const text = await turn('d4 e5 Nf3 e4 Ng5 d5 c4 h6 Nh3 dxc4 e3 Bxh3');
  assert.match(text, /Black captured instead of saving it, so once you take back, the pawn on c4 is still attacked/);
  assert.match(text, /recapture with gxh3/);
});

// Third batch (10 Dec 2026) and the merged hint.
test('every turn comment carries the hint questions and answers, and Show the move adds only the move', async () => {
  const moves = 'd4 Nf6 Nf3 g6'.split(' ');
  const { lesson } = await lessonFor({ mode: 'turn', moves });
  assert.match(lesson.explanation, /\n\nBefore you move:\n• /);
  const shown = (await lessonFor({ mode: 'hint', moves, level: 3, moveOnly: true })).lesson.explanation;
  assert.doesNotMatch(shown, /\?/);
  assert.match(shown, /^• \S+/);
});

test('the centre advice says why the other centre pawn push would lose the pawn', async () => {
  const text = await turn('d4 Nf6 Nf3 g6');
  if (/c-pawn: on c4/.test(text)) assert.match(text, /Not e4 yet: Black’s knight on f6 attacks that square/);
});

test('a pawn break names the pawn that makes it', async () => {
  const text = await turn('d4 Nf6 Nf3 g6 Nc3 Bg7 e4 O-O Be2 c5 e5 Ne8 O-O cxd4 Nxd4 Nc6 Nxc6 bxc6 Qd4 d6 Bf4 c5 Qe4 Rb8 Nb5 Bb7 Qc4 Qb6 exd6 Ba6 a4 exd6 Rad1 Rd8');
  if (/Challenge Black’s pawn on c5/.test(text)) assert.match(text, /with your b-pawn \(b4\)/);
});

test("a recapture is explained once, with why this piece takes back", async () => {
  const text = (await lessonFor({ mode: 'turn', strategy: 'london', moves: 'd4 d5 Bf4 Nf6 e3 Bf5 Nf3 e6 c3 c5 Bd3 Bxd3 Qxd3 cxd4'.split(' ') })).lesson.explanation;
  assert.equal(text.match(/an even trade/g).length, 1);
  assert.doesNotMatch(text, /Which of your pieces can take back/);
  assert.match(text, /Why with the [ce]-pawn: it puts a pawn back in the centre/);
});

test("a fork takes the place of the castling plan, so the comment gives one instruction", async () => {
  const { lesson } = await lessonFor({ mode: 'turn', strategy: 'london', moves: 'd4 d5 Bf4 Nf6 e3 Bf5 Nf3 e6 c3 c5 Bd3 Bxd3 Qxd3 cxd4 cxd4 Bb4+ Nbd2 Ne4'.split(' ') });
  assert.equal(lesson.title, 'Look for a tactic');
  assert.match(lesson.explanation, /There is a fork available.*Use your queen on d3\. Why this comes first:/);
  assert.doesNotMatch(lesson.explanation, /castling/);
});

test("open-file advice says what the rook does there on this board", () => {
  const fen = 'r2qk2r/pp1nbpp1/2p1p1p1/8/8/6P1/PPPQ1PBP/R1B1R1K1 w kq - 0 13';
  const now = { variations: [{ score: { type: 'cp', value: 0 }, steps: [{ san: 'Rd1', uci: 'e1d1' }] }] };
  assert.match(generalPlan(fen, now).text, /your rook on e1 can go to d1, behind your queen on d2: together they press on Black’s knight on d7\./);
});

test("a plan move says which bishop it means, and that the f3 knight does not block g3", async () => {
  const lesson = async (strategy, moves) => (await lessonFor({ mode: 'turn', strategy, moves: moves.split(' ') })).lesson.explanation;
  assert.match(await lesson('london', 'd4 d5 Bf4 Nf6 e3 Bf5 Nf3 e6 c3 c5'), /light-squared bishop from f1 to d3\. This is the bishop that moves on light squares; your dark-squared one is already out on f4\./);
  assert.match(await lesson('kia', 'Nf3 d5'), /from g2 to g3\..*Your knight on f3 is not in the way/);
});

test("when Black's best reply takes the moved piece, the hint counts the exchange", async () => {
  const text = await hint('Nf3 d5 g3 c6 Bg2 Bf5 O-O e6 d3 h6 Nbd2 Nf6 e4 dxe4 dxe4 Bh7 e5 Nfd7 Re1 Nb6 a3 N8d7 Ne4 Be7');
  assert.match(text, /Nd6\+ .*to d6, where your pawn on e5 and queen on d1 protect it/);
  assert.match(text, /13…Bxd6\. That is a trade, not a lost knight: your pawn on e5 takes back \(14\.exd6\), your knight for Black’s bishop: an even trade\./);
});

test("the exchange count holds for other shapes: less back, nothing back, promotion, regained later, already a trade", () => {
  const count = (fen, ...sans) => replyCount(fen, new Chess(fen).move(sans[0]), sans);
  assert.match(count('4k3/5p2/4p3/8/5N2/8/4R3/4K3 w - - 0 1', 'Nxe6', 'fxe6', 'Rxe6+'), /so you give your knight for Black’s two pawns\. That is less in points/);
  assert.match(count('4k3/8/2p5/8/5N2/8/8/4K3 w - - 0 1', 'Nd5', 'cxd5'), /This costs material/);
  assert.match(count('1r4k1/P7/8/8/8/8/R7/3K4 w - - 0 1', 'a8=Q', 'Rxa8', 'Rxa8+'), /your pawn for Black’s rook: you come out ahead/);
  assert.match(count('6k1/8/8/8/2p5/8/1P6/R3K3 w - - 0 1', 'b3', 'cxb3', 'Ra3', 'Kf7', 'Rxb3'), /you get the material back/);
  assert.equal(count('4k3/8/3p4/4n3/8/5N2/4R3/4K3 w - - 0 1', 'Nxe5', 'dxe5', 'Rxe5+'), '');
  assert.equal(count('4k3/8/8/8/8/8/4R3/4K3 w - - 0 1', 'Re3', 'Kd7'), '');
});

test("a recapture with a pawn claims an open file only for a rook that is on it", async () => {
  const { recaptureWhy } = await import('../lib/coach.mjs');
  const why = (fen, san) => recaptureWhy(fen, new Chess(fen).move(san));
  assert.match(why('4k3/8/8/8/8/1b6/P1P5/R3K3 w - - 0 1', 'axb3'), /opens the a-file for your rook on a1/);
  assert.doesNotMatch(why('4k3/8/8/8/8/1b6/P1P5/4K2R w - - 0 1', 'axb3'), /file/);
});

test("a better move is not said to head for a square it was forced to by a check, or could reach at once", async () => {
  const { lineReason } = await import('../lib/coach.mjs');
  // The king answers a check on its second move, and could have gone to h3 in one.
  assert.equal(lineReason('8/1p4p1/p3k2p/3pp2n/8/1P4KP/Pr4P1/R7 w - - 0 26', ['Kg4', 'Nf6+', 'Kh4', 'Rxb3']), '');
  assert.match(lineReason('4k3/p7/8/8/8/8/8/4K2R w K - 0 1', ['O-O', 'a6', 'Re1+', 'Kd7']), /^brings your rook on h1 into play: it can come to e1/);
  // Nor does a piece make room for itself when it goes back.
  assert.equal(lineReason('4k3/7p/8/8/8/6K1/8/8 w - - 0 1', ['Kh2', 'h6', 'Kg3', 'h5']), '');
  assert.match(lineReason('4k3/8/4p3/8/8/8/8/4K1N1 w - - 0 1', ['Ne2', 'Kd7', 'Nf4', 'Kd6']), /heads for f4, where it attacks Black’s pawn on e6/);
});

test("a search that runs long answers with the lines it has instead of failing", async () => {
  const { analyse } = await import('../lib/engine.mjs');
  // At depth 16 with three lines this position ran past the 20-second limit and the player got an error.
  const game = new Chess();
  for (const san of 'c4 d5 e3 dxc4 Bxc4 c5 Qb3 e6 Nf3 Nc6 Qc3 Na5 Bb5+ Bd7 Bxd7+ Kxd7 Qd3+ Kc8 Nc3 Qxd3 Nb5 Qxb5 d4 cxd4 Nxd4 Bb4+ Bd2 Bxd2+ Kxd2 Qxb2+ Kd3'.split(' ')) game.move(san);
  const result = await analyse(game.fen());
  assert.equal(result.variations.length, 3);
  assert.equal(new Set(result.variations.map(v => v.steps[0].uci)).size, 3);
});

test("a threat by a pawn on a piece says the piece goes, not that Black wins a pawn", async () => {
  const text = await turn('Nf3 d5 g3 c6 Bg2 Bf5 O-O e6 d3 h6 Nbd2 Nf6 e4 dxe4 dxe4 Bh7 e5 Nfd7 Re1 Nb6 a3 N8d7 Ne4 Be7 Nd6+ Bxd6 exd6 O-O b3 Nf6 c4 Qd7 Bd2 Rfd8 c5 Nbd5 Ne5 Qe8 b4 Nd7 f4 f6');
  assert.match(text, /Black threatens fxe5, taking your knight on e5: even if you take back, you get only a pawn \(worth 1\) for your knight \(worth 3\)/);
  assert.doesNotMatch(text, /winning a pawn/);
});

test("a move that gives up a guard says which guard and how", async () => {
  const { guardLost } = await import('../lib/coach.mjs');
  const why = (fen, san, reply) => { const white = new Chess(fen).move(san); return guardLost(white, new Chess(white.after).move(reply)); };
  // Stands in the way of the guard.
  assert.equal(why('r4rk1/pp1q1ppb/1npPpn1p/8/2P5/PP3NP1/5PBP/R1BQR1K1 w - - 1 17', 'Bd2', 'Qxd6'), 'your bishop on d2 now stands between your queen on d1 and your pawn on d6, so the queen no longer guards it.');
  // Was the guard itself.
  assert.equal(why('3rk3/8/8/8/3P4/5N2/8/4K3 w - - 0 1', 'Ng5', 'Rxd4'), 'your knight on f3 was guarding your pawn on d4, and from g5 it no longer does.');
  // Opened the line for Black.
  assert.equal(why('4k3/8/8/r7/8/N7/R7/4K3 w - - 0 1', 'Nc4', 'Rxa2'), 'your knight left a3, which opened the line from Black’s rook on a5 to your rook on a2.');
  // Lost before the move too, or still guarded: your move is not the cause.
  assert.equal(why('3rk3/8/8/8/3P4/8/8/4K1N1 w - - 0 1', 'Nh3', 'Rxd4'), '');
  assert.equal(why('3rk3/8/8/8/3P4/4PN2/8/4K3 w - - 0 1', 'Ng5', 'Rxd4'), '');
});

// 14–15 Dec 2026.
test('with a game plan, the pin answer names the plan move that Show the move gives', async () => {
  const moves = 'd4 d5 Bf4 Nc6 e3 Nf6 Nf3 Bg4 h3 Bh5'.split(' ');
  const { lesson } = await lessonFor({ mode: 'turn', moves, strategy: 'london' });
  const shown = (await lessonFor({ mode: 'hint', moves, level: 3, moveOnly: true, strategy: 'london' })).lesson.explanation;
  if (/^• c3/.test(shown)) {
    assert.match(lesson.explanation, /your London System plan continues with a move by your c-pawn/);
    assert.doesNotMatch(lesson.explanation, /knight on b1/);
  }
});

test('an exchange that started a move earlier is counted whole, and the opened file says which pawn left it', async () => {
  const text = await turn('d4 Nf6 Bf4 e6 e3 d5 Nf3 c5 c3 Nc6 Bd3 Qb6 Qc2 cxd4 exd4 Be7 Nbd2 O-O O-O Qc7 Bxc7 a6 Rfe1 b5 a3 Ra7 Bb6 Rb7 Bc5 Nd7 Bxe7 Nxe7 Bxh7+ Kh8 Bd3 f5 Rxe6 Nf6 Rxa6 Ne4 Ra5 Bd7 Re1 Ng6 Nb3 Rc8 Nc5 Nxc5 dxc5 Rxc5');
  assert.match(text, /On c5 you lost your knight and then your pawn \(4 points in all\) for Black’s knight \(worth 3\): the exchange cost you 1 point/);
  assert.doesNotMatch(text, /2 points ahead/);
  assert.match(text, /half-opened the d-file for you: your d-pawn left it when it took on c5.*only Black’s pawn on d5/);
});

test('the game review links the costly moves and counts them the same way in every section', async () => {
  const moves = 'd4 d5 Nc3 e6 e4 c6 Nf3 g6 Bf4 Bg7 Bd3 Ne7 O-O O-O Qe2 h6 Rad1 Qb6 Qe3 Qxb2 a4 a6 Qd2 Kh7 Rb1 Qa3 Ra1 Qb4 Rfb1 Qa5 exd5 exd5 h4 Nf5 g3 Nxd4 Nxd4 Bxd4 Rb3 c5 Bxh6 Bxc3 Rxc3 Re8 h5 Bg4 hxg6+ fxg6 Qg5 Bf5 Rca3 Re1+ Rxe1 Qxe1+ Kg2 Qb4 Rb3 Qe1 Rxb7+ Bd7 Qxg6+ Kh8 Qg7#'.split(' ');
  const text = (await lessonFor({ mode: 'summary', moves })).lesson.explanation;
  assert.match(text, /What your costly moves had in common:\n• .*Habit:/);
  const total = [...text.matchAll(/(\d+) costly decisions/g)].reduce((sum, m) => sum + Number(m[1]), 0);
  const stated = /of your (\d+) costly moves/.exec(text)?.[1];
  if (stated) assert.equal(Number(stated), total);
});

test('the board draws a1 dark and h1 light, so the bishops sit on the colours the tutor names', async () => {
  const { readFile } = await import('node:fs/promises');
  const app = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
  const rules = [...app.matchAll(/\(file \+ rank\) % 2 === (\d) \? ' dark'/g)].map(m => Number(m[1]));
  assert.ok(rules.length >= 2);
  // a1: file 0, rank 1.
  for (const odd of rules) assert.equal((0 + 1) % 2 === odd, true);
});

test('a threat hint names the piece the threat wins, not the empty square the threatening move lands on', async () => {
  const text = await hint('Nf3 c6 g3 d5 Bg2 Bf5 O-O e6 d3 Nf6 Nbd2 Nbd7 e4 dxe4 dxe4 Nxe4 Nd4 Nxd2 Bxd2 Bg6 b4 Be7 h4 h6 b5 cxb5 Bxb7 Rb8 Bc6 Qb6 Be3 Qa5 Bxd7+ Kxd7 Nb3+ Ke8 Nxa5 Be4');
  assert.doesNotMatch(text, /• [A-Ha-h][1-8] is a target/);
  assert.match(text, /Black’s bishop on e4 is a target/);
});

test('Show the move explains the engine’s line in words, from board facts', async () => {
  const { linePlain } = await import('../lib/hints.mjs');
  const fork = linePlain('r1bqk2r/pppp1ppp/2n2n2/2b1p1N1/2B1P3/8/PPPP1PPP/RNBQK2R w KQkq - 6 5', ['Nxf7', 'Bxf2+', 'Kf1', 'Qe7', 'Nxh8']);
  assert.match(fork, /^Nxf7: your knight takes Black’s pawn on f7 and attacks Black’s queen on d8 and Black’s rook on h8 at once\./);
  assert.match(fork, /Then you get out of check with Kf1\. Black saves the queen: Qe7\. Then Nxh8: your knight takes Black’s rook on h8\.$/);
  const bishop = linePlain('r3k2r/B3bpp1/4p2p/Np3b2/3Q3P/6P1/P4P2/2R2RK1 w - - 2 23', ['Rc7', 'Kf8', 'Qd7', 'Kg8', 'Qxe7']);
  assert.match(bishop, /Rc7: your rook attacks Black’s bishop on e7\. Black’s king steps to f8 \(Kf8\) and still defends the bishop\./);
  assert.match(bishop, /no longer defends the bishop\. Then Qxe7: your queen takes the bishop\.$/);
  // Long lines stay as moves only.
  assert.equal(linePlain('r1bqk2r/pppp1ppp/2n2n2/2b1p1N1/2B1P3/8/PPPP1PPP/RNBQK2R w KQkq - 6 5', ['Nxf7', 'Bxf2+', 'Kf1', 'Qe7', 'Nxh8', 'd5', 'exd5']), '');
  const text = await hint('e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 Bc5');
  assert.match(text, /In the engine’s line, 5\.Nxf7 .*\n {2}In words: Nxf7: your knight takes/);
});

const kia = 'Nf3 d5 g3 Nf6 Bg2 g6 O-O Bg7 d3 c6 Nbd2 O-O e4 dxe4 dxe4 h6 e5 Nfd7 Re1 e6 h4 a6 Nc4 Ra7 Be3 b6';
test('a missed move that pins is credited with the pin, as the turn before said', async () => {
  const text = await turn(`${kia} Qd6 Rc7`);
  assert.match(text, /Qd2 was stronger: it pins Black’s knight on d7 to Black’s queen on d8/);
});

test('a quiet refutation is not said to win material by itself: it defends what the better move would take', async () => {
  const text = await turn(`${kia} Qd6 Rc7 Qd2 c5 Rad1 Qe7 Nd6 Bb7`);
  assert.doesNotMatch(text, /answer Kh7, winning/);
  assert.match(text, /let Black play Kh7 \(which Black did not find\), which defends Black’s pawn on h6\. Bxh6 was stronger/);
});

test('a capture that Black takes back evenly is called a trade, with the discovered attack named', async () => {
  const text = await hint(`${kia} Qd6 Rc7 Qd2 c5 Rad1 Qe7 Nd6 Bb7`);
  assert.match(text, /Nxb7 takes Black’s bishop on b7\. It also uncovers your queen on d2, which now attacks Black’s knight on d7\./);
  assert.match(text, /it is an even trade, your knight for Black’s bishop, not a sacrifice/);
  assert.match(text, /In words: Nxb7: .*Then Bxh6: your bishop takes Black’s pawn on h6/);
});

test('after a completed trade, a further capture on that square is a new gain, not taking back', async () => {
  const text = await turn('d4 Nf6 Bf4 d5 e3 Nc6 Nf3 Bg4 c3 e6 h3 Bd6 hxg4 Bxf4 exf4 Nxg4 Nh4 Nf6 Nd2 a6 Bd3 Qd6 Qf3 g6 O-O h5 Rae1 Ng4 g3 Ne7 a3 Nf5 Bxf5 gxf5');
  assert.doesNotMatch(text, /gets back 1 of the 3|recapture with Nxf5/);
  assert.match(text, /Black’s pawn on f5 is loose too: Nxf5 wins it, a pawn more for you\. Black cannot take back: Black’s pawn on e6 is pinned to its king by your rook on e1\./);
  assert.doesNotMatch(text, /Before you move/);
});

test('a rook already on a half-open file is acknowledged before another file is suggested', async () => {
  const text = await hint('d4 d5 Bf4 Nf6 e3 Bf5 Bd3 Be6 Nf3 c5 dxc5 Nc6 Nbd2 g6 O-O Bg7 Nd4 Nxd4 exd4 O-O c3 Nh5 Be3 Qc7 b4 Nf4 Bb5 Bh6 Re1 Nh3+ gxh3 Bxe3 Rxe3 Qc8');
  assert.doesNotMatch(text, /The g-file is half-open: a rook there would have more scope/);
  assert.match(text, /Your rook on e3 already uses the half-open e-file\. The g-file is half-open too, and it leads at Black’s king on g8/);
});

test('a discovered attack is said once, naming the uncovered piece', async () => {
  const text = await hint('d4 h6 Bf4 e6 e3 h5 Nf3 a6 c3 Ra7 Bd3 b6 Nbd2 Bb7 O-O c6 e4 Be7 Nc4 g5 Be5 Rh7');
  if (/Nd6\+/.test(text)) {
    assert.equal(text.match(/uncovers/g).length, 1);
    assert.match(text, /Nd6\+ gives check and uncovers your bishop on d3, which now attacks Black’s pawn on a6\./);
  }
});

test('a king move among the candidates says what it does and why, not a stock phrase about the corner', async () => {
  const text = await turn('d4 Nf6 Bf4 d5 e3 Nc6 Nf3 Bg4 c3 e6 h3 Bd6 hxg4 Bxf4 exf4 Nxg4 Nh4 Nf6 Nd2 a6 Bd3 Qd6 Qf3 g6 O-O h5 Rae1 Ng4 g3 Ne7 a3 Nf5 Bxf5 gxf5 Nxf5 Qb6 b4 O-O-O Ne3 Rdg8');
  assert.doesNotMatch(text, /toward the safety of the corner/);
  if (/Your king on g1, which could/.test(text)) assert.match(text, /Your king on g1, which could [^\n]*Why: /);
});

test('a Black pawn one step from checking your king is named, and a pin along a file says what the pawn still can do', async () => {
  const base = 'd4 Nf6 Bf4 d5 e3 Nc6 Nf3 Bg4 c3 e6 h3 Bd6 hxg4 Bxf4 exf4 Nxg4 Nh4 Nf6 Nd2 a6 Bd3 Qd6 Qf3 g6 O-O h5 Rae1 Ng4 g3 Ne7 a3 Nf5 Bxf5 gxf5 Nxf5 Qb6 b4 O-O-O Ne3 Nf6 f5 h4 g4';
  const pawn = await turn(`${base} h3`);
  assert.match(pawn, /pawn on h3/);
  assert.match(pawn, /…h2 would give check/);
  assert.doesNotMatch(pawn, /^• A quiet/m);
  const pin = await turn(`${base} Rdg8`);
  assert.match(pin, /Black’s Rdg8 \(the rook from d8 to g8\) pins your pawn on g4/);
  assert.match(pin, /can still step forward, but it cannot take anything, so it no longer guards your pawn on f5/);
  assert.match(pin, /moves your king off the g-file, which ends the pin/);
  assert.doesNotMatch(pin, /piece behind off the line with/);
});

test('a queen aimed at a square next to your king that you cover is explained, not ignored; a safe pawn push that hits a candidate is named', async () => {
  const base = 'd4 Nf6 Bf4 d5 e3 Nc6 Nf3 Bg4 c3 e6 h3 Bd6 hxg4 Bxf4 exf4 Nxg4 Nh4 Nf6 Nd2 a6 Bd3 Qd6 Qf3 g6 O-O h5 Rae1 Ng4 g3 Ne7 a3 Nf5 Bxf5 gxf5 Nxf5 Qb6 b4 O-O-O Ne3 Nf6 f5 h4 g4 Rdg8 Kh1 h3';
  const aim = await turn(`${base} Rg1 Qd6`);
  assert.match(aim, /Black’s Qd6 aims the queen at h2, next to your king\. It is not a threat yet: your king covers h2/);
  const kick = await turn(base);
  assert.match(kick, /Black can hit it with …h2, but that costs Black a move too, and the pawn on h2 can go no further/);
  assert.doesNotMatch(kick, /hit it with …e5/);
});

test('a tactic in the plan move leads the comment instead of showing up only in Before you move', async () => {
  const text = await turn('d4 Nc6 Nf3 e6 Nc3 b6 e4 Nf6 Bd3 Nb4 O-O Be7 e5 Nfd5 Bd2 Nxd3 cxd3 O-O Rc1 d6');
  const [top, guide] = text.split('\n\nBefore you move:');
  assert.match(top, /^There is a discovered attack available: Black will have to answer it\. Use your knight on c3\. The same move has a second point: /);
  assert.doesNotMatch(guide, /discovered attack available/);
});

test('a promoting capture is a pawn for the piece, says who can take back, and a free piece is "take it", not "look for a fork"', async () => {
  const base = 'd4 Nf6 Bf4 d5 e3 Nc6 Nf3 Bg4 c3 e6 h3 Bd6 hxg4 Bxf4 exf4 Nxg4 Nh4 Nf6 Nd2 a6 Bd3 Qd6 Qf3 g6 O-O h5 Rae1 Ng4 g3 Ne7 a3 Nf5 Bxf5 gxf5 Nxf5 Qb6 b4 O-O-O Ne3 Nf6 f5 h4 g4 Rdg8 Kh1 h3 Rg1 Qd6 g5 Ne4 Nxe4 dxe4 Qxe4 h2';
  const promo = await turn(base);
  assert.match(promo, /the pawn becomes a (knight|queen) there with check from Black’s rook on h8, and even if you take it back \(only with the king: it is in check\), Black has won your rook for a pawn/);
  assert.doesNotMatch(promo, /you get only a knight/);
  const loose = await turn(`${base} Rg4 Rh7 f6 Rg6 Nc4 Qf8 Ne5 Rg8`);
  assert.match(loose, /Black’s rook on h7 is undefended: take it\./);
  assert.doesNotMatch(loose, /Look for a fork/);
  const trade = await turn(`${base} Rg4 Rh7 f6 Rg6 Nc4 Qf8 Ne5 Rg8 Qxh7 Rh8 Qxf7 Qxf7`);
  assert.match(trade, /the exchange is not over\. Take back with Nxf7 and you trade queens and keep the pawn you took/);
  assert.doesNotMatch(trade, /You gave your queen|trade is complete/);
});
