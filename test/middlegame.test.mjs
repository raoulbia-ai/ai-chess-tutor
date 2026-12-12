import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { lessonName, lessonsOn, middlegame, middlegameIds, middlegameReview, servedBy, taughtList } from '../lib/middlegame.mjs';
import { planReview } from '../lib/strategy.mjs';
import { lessonFor } from '../lib/lesson.mjs';
import { stopEngine } from '../lib/engine.mjs';
import { stopClassical } from '../lib/positional.mjs';

test.after(() => { stopEngine(); stopClassical(); });

// The model games the lessons cite: the lesson must be recognised in its own game, and carried out by the move named.
const games = {
  'lead-in-time': ['14.Rd1', 'e4 e5 Nf3 d6 d4 Bg4 dxe5 Bxf3 Qxf3 dxe5 Bc4 Nf6 Qb3 Qe7 Nc3 c6 Bg5 b5 Nxb5 cxb5 Bxb5+ Nbd7 O-O-O Rd8 Rxd7 Rxd7 Rd1 Qe6 Bxd7+ Nxd7 Qb8+ Nxb8 Rd8#'],
  'opposite-castling': ['14.h5', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6 Be3 Bg7 f3 Nc6 Qd2 O-O Bc4 Bd7 h4 Rc8 Bb3 Ne5 O-O-O Nc4 Bxc4 Rxc4 h5 Nxh5 g4 Nf6'],
  'your-isolated-pawn': ['13.Ne5', 'c4 e6 Nf3 d5 d4 Nf6 Bg5 Be7 Nc3 O-O e3 Nbd7 Bd3 c5 O-O cxd4 exd4 dxc4 Bxc4 Nb6 Bb3 Bd7 Qd3 Nbd5 Ne5 Bc6 Rad1 Nb4 Qh3 Bd5 Nxd5 Nbxd5 f4 Rc8 f5 exf5 Rxf5 Qd6 Nxf7'],
  'their-isolated-pawn': ['23.Rfd1', 'd4 Nf6 c4 e6 Nf3 d5 Nc3 Be7 Bf4 O-O e3 c5 dxc5 Nc6 Qc2 Qa5 a3 Bxc5 Rd1 Be7 Nd2 Bd7 Be2 Rfc8 O-O Qd8 cxd5 exd5 Nf3 h6 Ne5 Be6 Nxc6 Rxc6 Bf3 Qb6 Be5 Ne4 Qe2 Nxc3 Bxc3 Rd8 Rd3 Rcd6 Rfd1 R6d7 R1d2 Qb5 Qd1 b6'],
  'hanging-pawns': ['19.Nxe6', 'c4 e6 Nf3 d5 d4 Nf6 Nc3 Be7 Bg5 O-O e3 h6 Bh4 b6 cxd5 Nxd5 Bxe7 Qxe7 Nxd5 exd5 Rc1 Be6 Qa4 c5 Qa3 Rc8 Bb5 a6 dxc5 bxc5 O-O Ra7 Be2 Nd7 Nd4 Qf8 Nxe6 fxe6'],
  'pawn-on-e5': ['11.h4', 'e4 e6 d3 d5 Nd2 Nf6 g3 c5 Bg2 Nc6 Ngf3 Be7 O-O O-O e5 Nd7 Re1 b5 Nf1 b4 h4 a5 Bf4 a4 a3 bxa3 bxa3 Na5 Ne3 Ba6 Bh3 d4'],
  outpost: ['17.Nd5', 'e4 c5 Nf3 e6 d4 cxd4 Nxd4 Nf6 Nc3 d6 Be2 Be7 O-O O-O Be3 Nc6 f4 Qc7 Qe1 Nxd4 Bxd4 e5 Be3 Be6 f5 Bc4 Bxc4 Qxc4 Bg5 Rfe8 Bxf6 Bxf6 Nd5 Bd8'],
  'open-file': ['22.Rac1', 'e4 e6 d4 d5 Nc3 Bb4 e5 c5 Bd2 Ne7 Nb5 Bxd2+ Qxd2 O-O c3 b6 f4 Ba6 Nf3 Qd7 a4 Nbc6 b4 cxb4 cxb4 Bb7 Nd6 f5 a5 Nc8 Nxb7 Qxb7 a6 Qf7 Bb5 N8e7 O-O h6 Rfc1 Rfc8 Rc2 Qe8 Rac1 Rab8'],
};
for (const [id, [named, text]] of Object.entries(games)) test(`the ${id} lesson is recognised in its model game`, () => {
  const game = new Chess(), served = [];
  for (const san of text.split(' ')) { const fen = game.fen(), move = game.move(san); if (move.color === 'w' && servedBy(fen, move, id)) served.push(`${fen.split(' ')[5]}.${move.san}`); }
  assert.ok(served.includes(named), `${named} not in ${served}`);
});

const ids = fen => lessonsOn(fen).map(entry => entry.lesson.id);
test('structures are told apart', () => {
  // The exchanged Queen's Gambit: a minority attack for White. With the e-pawn gone instead of the c-pawn it is the e-file game.
  assert.ok(ids('r1bqr1k1/pp1nbppp/2p2n2/3p2B1/3P4/2NBPN2/PPQ2PPP/R3K2R w KQ - 6 10').includes('minority-attack'));
  const eFile = ids('r2q1rk1/pp2bppp/2n1pn2/3p4/3P4/2P2N2/PP1NBPPP/R1BQ1RK1 w - - 6 11');
  assert.ok(eFile.includes('e-file') && !eFile.includes('minority-attack') && !eFile.includes('your-isolated-pawn'));
  assert.ok(ids('r4rk1/pp3ppp/2n2q2/3p4/8/2P1BB2/PP3PPP/R2Q1RK1 w - - 0 16').includes('two-bishops') === false, 'Black needs two minor pieces for the two bishops to matter');
});
test('no middlegame lesson in the opening or in an endgame', () => {
  assert.deepEqual(ids(new Chess().fen()), []);
  assert.deepEqual(ids('4k3/ppp2ppp/8/3p4/8/3R4/PPP2PPP/4K3 w - - 0 30'), []);
});

// Every text a lesson can give on real boards reads as a sentence, with nothing missing.
test('lesson texts are complete on every board of the model games', () => {
  const seen = new Set();
  for (const [, text] of Object.values(games)) {
    const game = new Chess();
    for (const san of text.split(' ')) {
      if (game.turn() === 'w') for (const { lesson, facts } of lessonsOn(game.fen())) {
        seen.add(lesson.id);
        const t = lesson.teach(facts);
        for (const part of ['board', 'why', 'plan', 'mistake']) assert.match(t[part], /\.$/, `${lesson.id} ${part}`);
        for (const value of [...Object.values(t), ...Object.values(lesson.links).map(link => link(facts))]) assert.doesNotMatch(value ?? '', /undefined|null|NaN|\[object/, lesson.id);
      }
      game.move(san);
    }
  }
  assert.ok(seen.size >= 11, [...seen].join());
});

const lineFrom = (fen, sans, value) => { const game = new Chess(fen); return { score: { type: 'cp', value }, steps: sans.map(san => ({ san: game.move(san).san })) }; };
const play = text => { const game = new Chess(); for (const san of text.split(' ')) game.move(san); return game.fen(); };
// 10.Qe2 was next: White has castled, Black's king is on e8, and the d- and e-files are open.
const moves = 'Nf3 c6 g3 d5 Bg2 Bf5 O-O e6 d3 Nf6 Nbd2 Nbd7 e4 dxe4 dxe4 Nxe4 Nxe4 Bxe4';
const fen = play(moves), previous = play(moves.split(' ').slice(0, -2).join(' '));
const now = { variations: [lineFrom(fen, ['Qe2', 'Nf6', 'Rd1'], -20)] };

test('a lesson is given once, then moves are linked to it once for each way', () => {
  const first = middlegame({ fen, previous, now, planned: 'Qe2', taught: [], ply: 18 });
  assert.match(first.lesson, /^Middlegame idea: Use a lead in development/);
  assert.match(first.lesson, /a pawn behind in material, but ahead in time/);
  assert.deepEqual(first.taught, ['lead-in-time@18']);
  const next = middlegame({ fen, previous, now, planned: 'Qe2', taught: taughtList(first.taught), ply: 20 });
  assert.equal(next.lesson, null);
  assert.match(next.link, /That move fits your middlegame idea, “Use a lead in development before it fades”: Black has to answer a threat/);
  const again = middlegame({ fen, previous, now, planned: 'Qe2', taught: taughtList([...first.taught, ...next.taught]), ply: 22 });
  assert.equal(again.link, null);
});
test('nothing is taught when it is not quiet, not stable, or the engine disagrees', () => {
  assert.equal(middlegame({ fen, previous, now, taught: [], ply: 18, quiet: false }).lesson, null);
  assert.equal(middlegame({ fen, previous: new Chess().fen(), now, taught: [], ply: 18 }).lesson, null);
  assert.equal(middlegame({ fen, previous, now: { variations: [lineFrom(fen, ['a3', 'a6', 'b3', 'b6'], -20)] }, taught: [], ply: 18 }).lesson, null);
  assert.equal(middlegame({ fen, previous, now: { variations: [lineFrom(fen, ['Qe2'], -600)] }, taught: [], ply: 18 }).lesson, null);
});
test('what the browser sends as taught is checked', () => {
  assert.deepEqual(taughtList(['outpost@24', 'outpost:knight@28', 'nope@3', 'outpost', 7, '<b>@2', 'plan-over@18']).map(entry => entry.key), ['outpost', 'outpost:knight', 'plan-over']);
  assert.deepEqual(taughtList('outpost@24'), []);
});
test('the review names the moves that used a lesson', () => {
  const played = `${moves} Qe2 Nf6 Rd1 Qb6`.split(' ');
  assert.match(middlegameReview(played, taughtList(['lead-in-time@18'])), /you put it into practice with 10\.Qe2 and 11\.Rd1/);
  assert.match(middlegameReview(played, taughtList(['outpost@18'])), /none of your moves used it/);
  assert.equal(middlegameReview(played, []), '');
  for (const id of middlegameIds) assert.ok(lessonName(id));
});
test('the review does not blame you for ideas the plan could no longer reach', () => {
  const text = planReview(`${moves} Qe2 Nf6`.split(' '), 'kia');
  assert.match(text, /that is fine\. From move 9 on the plan no longer fitted: your e-pawn, which the plan is built around, was gone/);
  assert.doesNotMatch(text, /look for a moment/);
});

test('a turn comment ends the plan, teaches the lesson, and only does so for a browser that keeps track', async () => {
  const request = { mode: 'turn', automatic: true, strategy: 'kia', moves: moves.split(' ') };
  const { lesson, taught } = await lessonFor({ ...request, taught: [] });
  assert.match(lesson.explanation, /Your King’s Indian Attack plan has done its job: your e-pawn, which the plan is built around, is gone\./);
  assert.match(lesson.explanation, /\n\nMiddlegame idea: Use a lead in development before it fades\n• On the board: /);
  assert.deepEqual(taught, ['plan-over@18', 'lead-in-time@18']);
  const second = await lessonFor({ ...request, taught });
  assert.doesNotMatch(second.lesson.explanation, /done its job|Middlegame idea:/);
  // A page opened before this version sends no list: it would be taught the same thing every turn.
  assert.doesNotMatch((await lessonFor(request)).lesson.explanation, /Middlegame idea:/);
});
test('a long mate is not called one check away', async () => {
  const { lesson } = await lessonFor({ mode: 'hint', level: 2, moves: `${moves} Qe2 Nf6 Rd1 Qb6 a4 Rd8 a5 Rxd1+ Qxd1 Qc7 Bf4 Qc8 Qd4 Bd5 Qxa7 Be7 a6 bxa6 Ne5 Bxg2 Kxg2 O-O Qxe7 Re8 Qxf7+ Kh8 Bh6 gxh6`.split(' ') });
  assert.match(lesson.explanation, /force mate in \d moves/);
  assert.doesNotMatch(lesson.explanation, /one check is enough/);
});
