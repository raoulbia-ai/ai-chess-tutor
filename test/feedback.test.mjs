// Regressions from the app's feedback inbox (Nov–Dec 2026): comments that stated a fact without advice or a why.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { lessonFor } from '../lib/lesson.mjs';
import { stopEngine } from '../lib/engine.mjs';
import { stopClassical } from '../lib/positional.mjs';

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
test('plan advice that repeats last turn’s idea says why it repeats', async () => {
  const text = await turn('d4 g6 e3 Bg7 Nf3 d6 Nc3 Nc6 Bd3 Bd7 h3 Nf6');
  assert.match(text, /same (advice|idea) as last turn/);
});

test('level 1 of a retreat-or-trade hint asks about these pieces, not a checklist', async () => {
  const { levels } = await lessonFor({ mode: 'hint', moves: 'd4 g6 e4 Bg7 Nf3 Nf6 Nc3 O-O Bd3 Ne8 O-O f5 exf5 gxf5 Re1 e6 d5 Qf6 dxe6 dxe6 Bg5 Qg6 Qe2 Bf6'.split(' '), level: 1 }, undefined, { allLevels: true });
  assert.match(levels[0], /does Black’s bishop on f6 do more for Black than your bishop on g5 does for you/);
});
