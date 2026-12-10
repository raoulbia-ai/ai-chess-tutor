import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { discoveredLead, turnComment } from '../lib/coach.mjs';
import { threatsBy } from '../lib/analysis.mjs';
import { analyse, stopEngine } from '../lib/engine.mjs';
import { lessonFor } from '../lib/lesson.mjs';

after(stopEngine);
const comment = moves => {
  const game = new Chess();
  for (const move of moves.split(' ')) game.move(move);
  const [white, black] = game.history({ verbose: true }).slice(-2);
  return turnComment({ white, black }, fen => analyse(fen));
};

test('Black hanging the queen is pointed out without naming the move', async () => {
  const { title, explanation } = await comment('e4 e5 Nf3 Qg5');
  assert.equal(title, 'Black slipped');
  assert.match(explanation, /Black’s Qg5 was a mistake\. Black’s queen on g5 is undefended\./);
  assert.doesNotMatch(explanation, /Nxg5/);
});

test('a threat against your pieces is named with what it wins', async () => {
  const { explanation } = await comment('e4 e5 Nf3 Nc6 Bc4 Nd4 Nxe5 Qg5');
  assert.match(explanation, /Black threatens Q(?:xe5|xg2)/);
  assert.match(explanation, /Your Nxe5 was a (?:mistake|blunder)/);
});

test('a mate in one outweighs everything else', async () => {
  const { explanation } = await comment('e4 e5 Qh5 Nc6 Bc4 Nf6');
  assert.equal(explanation, 'Black’s Nf6 was a mistake. There is a mate in one.');
});

test('a quiet opening gets a plan, not an invented threat', async () => {
  const { title, explanation } = await comment('e4 e5 Nf3 Nc6');
  assert.equal(title, 'Your next step');
  assert.doesNotMatch(explanation, /threat/i);
});

// Feedback 0301a094: "Your Qxe4 pins Black's pawn on e6 to the king" after Black had castled out of the pin.
test('a pin that Black’s reply already undid is not named', async () => {
  const { explanation } = await comment('d4 d5 c4 c6 e3 Nf6 Nc3 Bf5 Nf3 e6 Bd3 Bxd3 Qxd3 Bb4 a3 Bd6 e4 dxe4 Nxe4 Nxe4 Qxe4 O-O');
  assert.doesNotMatch(explanation, /pins Black’s pawn on e6/);
});

const queensGame = 'd4 d5 c4 c6 e3 Nf6 Nc3 Bf5 Nf3 e6 Bd3 Bxd3 Qxd3 Bb4 a3 Bd6 e4 dxe4 Nxe4 Nxe4 Qxe4 O-O Bg5 Qa5+ b4 Bxb4+ Ke2 Bc3 Rab1 Nd7 Rxb7 Nf6 Bxf6 gxf6 Rb3 e5 dxe5 Bxe5 Rd1 Rfe8';

// Feedback 2693e6a8: Bc7 and Bf4 were listed as two threats with no reason; both uncover the rook on e8.
test('a discovered-attack threat is named once, by how it works, with the king behind the target', async () => {
  const { explanation } = await comment(queensGame);
  assert.match(explanation, /^Black threatens a discovered attack: if Black’s bishop on e5 moves \(B\w+, for example\), Black’s rook on e8 attacks your queen on e4, and it cannot step aside, because your king on e2 stands behind it on the same line\./);
  assert.doesNotMatch(explanation, /Black also threatens B/);
});

// Feedback f02d6c92: "Bc7 uncovers an attack on your queen" and "Black threatens Rxe4, taking your queen" said the same thing.
test('an attack Black’s move uncovered is said once, not again as a threat', async () => {
  const lesson = await lessonFor({ mode: 'turn', moves: `${queensGame} Kf1 Bc7`.split(' ') });
  const text = lesson.lesson.explanation;
  assert.match(text, /^Black’s Bc7 uncovers an attack by Black’s rook on e8 on your queen on e4\. Your options:/);
  assert.doesNotMatch(text, /threatens Rxe4/);
  assert.equal(text.match(/uncovers an attack/g).length, 1);
});

// Review on PR #2: Nc4+ forks king and queen and only incidentally uncovers the rook on e8 against a defended rook.
test('a fork that also uncovers a line is not described as a discovered attack', async () => {
  const fen = '4r2k/8/1Q6/4n3/8/8/1K2RR2/8 w - - 0 1';
  const threat = await threatsBy(fen, 'b', {});
  assert.ok(threat, 'Black has a threat here');
  assert.equal(discoveredLead(fen, threat), null);
  for (const other of threat.others ?? []) assert.equal(discoveredLead(fen, other), null);
});

test('the options name the captured piece’s square, and a sentence never capitalises a pawn move', async () => {
  const options = await lessonFor({ mode: 'turn', moves: 'd4 e6 Nc3 Nc6 e3 Nf6 Nf3 Be7 e4 Rb8 d5 Nb4 a3 Na6 dxe6 fxe6 e5 Ng4 Qd4 h5 h3 Nh6 Bxh6 d5 Bxg7 c5 Qd3 Rf8 Qg6+ Kd7 Bb5+ Kc7 Ng5 Rg8'.split(' ') });
  assert.doesNotMatch(options.lesson.explanation, /on \d\+/);
  assert.match(options.lesson.explanation, /take Black’s pawn on e6/);
  const stronger = await lessonFor({ mode: 'turn', moves: 'd4 Nc6 Bf4 h5 e3 Nf6'.split(' ') });
  assert.match(stronger.lesson.explanation, /\be4 was stronger/);
  assert.doesNotMatch(stronger.lesson.explanation, /E4/);
});
