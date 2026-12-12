import { test, after } from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { boardFacts, planMoves, planOff, planReasons, planReview, strategyCatalogue, strategyChoice, strategyId, strategyIds, stepStatus, waitReason } from '../lib/strategy.mjs';
import { lessonFor } from '../lib/lesson.mjs';
import { stopEngine } from '../lib/engine.mjs';

after(stopEngine);
const fenAfter = line => { const game = new Chess(); for (const san of line.split(' ').filter(Boolean)) game.move(san); return game.fen(); };
// Engine analysis as the tutor gets it: top lines with a score for the side to move.
const line = (fen, san, cp) => { const move = new Chess(fen).move(san); return { score: { type: 'cp', value: cp }, steps: [{ san: move.san, uci: move.from + move.to }] }; };
const analysisOf = (fen, lines) => ({ variations: lines.map(([san, cp]) => line(fen, san, cp)) });

test('the catalogue lists each strategy with its set-up in the usual notation', () => {
  const plans = strategyCatalogue();
  assert.deepEqual(plans.map(p => p.id), ['london', 'kia']);
  assert.deepEqual(plans[0].setup.map(s => s.move), ['d4', 'Bf4', 'e3', 'Nf3', 'c3', 'Bd3', 'Nbd2', 'O-O']);
  assert.deepEqual(plans[1].setup.map(s => s.move), ['Nf3', 'g3', 'Bg2', 'O-O', 'd3', 'Nbd2', 'e4']);
  assert.equal(strategyId('london'), 'london');
  assert.equal(strategyId('<script>'), null);
});

test('plan moves start from the set-up and skip steps that are done or impossible', () => {
  assert.equal(planMoves(new Chess().fen(), 'london')[0].move.san, 'd4');
  assert.equal(planMoves(new Chess().fen(), 'kia')[0].move.san, 'Nf3');
  // e3 before Bf4 shuts the bishop in: Bf4 is no longer a legal plan move.
  const shut = planMoves(fenAfter('d4 d5 e3 Nf6'), 'london').map(c => c.move.san);
  assert.ok(!shut.includes('Bf4'));
  assert.ok(shut.includes('Nf3'));
  // A bishop that went elsewhere makes its step impossible, not missing.
  const board = new Chess(fenAfter('d4 d5 Bg5 Nf6'));
  assert.equal(stepStatus(board, { piece: 'b', from: 'c1', to: 'f4' }), 'gone');
  assert.equal(stepStatus(board, { piece: 'p', from: 'd2', to: 'd4' }), 'done');
});

test('a plan move is chosen only when the engine rates it close to its best', async () => {
  const fen = fenAfter('d4 d5');
  const close = await strategyChoice(fen, analysisOf(fen, [['c4', 40], ['Bf4', 15], ['Nf3', 30]]), 'london');
  assert.equal(close.choice.move.san, 'Bf4');
  assert.equal(close.choice.engineBest, 'c4');
  assert.match(close.choice.text, /^Your plan: the next step in your London System set-up is to bring your dark-squared bishop from c1 to f4\. Here, on f4 your bishop controls e5 and reaches 9 squares instead of 5\. Why it belongs to the plan: /);
  // Not among the top lines: one search of its own decides.
  const searched = [];
  const evaluate = async (f, uci) => {
    searched.push(uci);
    const move = new Chess(f).move({ from: uci.slice(0, 2), to: uci.slice(2, 4) });
    return { variations: [{ score: { type: 'cp', value: -80 }, steps: [{ san: move.san, uci }] }] };
  };
  const far = await strategyChoice(fen, analysisOf(fen, [['c4', 40], ['Nc3', 30], ['h3', 20]]), 'london', evaluate);
  assert.equal(far.choice, null);
  assert.equal(far.skipped.move.san, 'Bf4');
  assert.equal(searched.length, 2);
});

test('tactics and decided positions leave the plan out', async () => {
  const fen = fenAfter('d4 d5 Bf4 Nf6 e3 c5 c3 cxd4');
  // The best move recaptures: the plan waits.
  assert.equal((await strategyChoice(fen, analysisOf(fen, [['exd4', 20], ['cxd4', 10]]), 'london')).choice, null);
  const quiet = fenAfter('d4 d5');
  assert.equal((await strategyChoice(quiet, analysisOf(quiet, [['c4', 450], ['Bf4', 440]]), 'london')).choice, null);
  assert.equal((await strategyChoice(quiet, analysisOf(quiet, [['c4', 40], ['Bf4', 30]]), 'unknown')).choice, null);
});

test('the game review says how far the set-up got and which plan ideas were played', () => {
  const full = planReview('d4 d5 Bf4 Nf6 e3 e6 Nf3 Be7 c3 O-O Bd3 c5 Nbd2 Nc6 O-O b6 Ne5'.split(' '), 'london');
  assert.match(full, /^Your plan, the London System: you completed the whole set-up by move 8\./);
  assert.match(full, /you played Ne5 \(move 9\)/);
  const part = planReview('Nf3 d5 g3 Nf6 Bg2 e6'.split(' '), 'kia');
  assert.match(part, /you built 3 of its 7 set-up moves \(O-O, d3, Nbd2, e4 did not happen\)/);
  assert.match(part, /did not come up/);
  assert.equal(planReview(['e4'], 'nope'), '');
});

test('before the first move the tutor gives the plan’s first step and why', async () => {
  const openings = { london: /^Your plan: the first step in your London System set-up is to take the centre with your d-pawn\..*Why it belongs to the plan: /, kia: /^Your plan: the first step in your King’s Indian Attack set-up is to develop your knight to f3\..*Why it belongs to the plan: / };
  for (const [strategy, expected] of Object.entries(openings)) {
    const { lesson } = await lessonFor({ mode: 'turn', moves: [], strategy });
    assert.equal(lesson.title, 'Your move.');
    assert.match(lesson.explanation, expected);
    const hint = await lessonFor({ mode: 'hint', moves: [], strategy, level: 3 });
    assert.match(hint.lesson.explanation, strategy === 'london' ? /• d4\./ : /• Nf3\./);
  }
  // Without a strategy there is still advice with a reason.
  assert.match((await lessonFor({ mode: 'turn', moves: [] })).lesson.explanation, /Why: /);
  // After White's move the tutor still waits for Black.
  await assert.rejects(lessonFor({ mode: 'turn', moves: ['d4'], strategy: 'london' }), /Wait for Black/);
});

test('with a strategy, the turn comment and Show the move suggest the same plan move', async () => {
  const moves = 'd4 d5 Bf4 Nf6'.split(' ');
  const turn = await lessonFor({ mode: 'turn', moves, strategy: 'london' });
  const hint = await lessonFor({ mode: 'hint', moves, strategy: 'london', level: 3 });
  assert.match(turn.lesson.explanation, /^Your plan: the next step in your London System set-up is to support d4 with your e-pawn on e3\. Here, on e3 your e-pawn backs up your pawn on d4 and bishop on f4\./);
  assert.equal(hint.lesson.title, 'Your plan: London System');
  assert.match(hint.lesson.explanation, /• e3\./);
  // The comment's guidance does not repeat the plan.
  assert.equal(turn.lesson.explanation.match(/support d4/g).length, 1);
  // Without a strategy the tutor works as before.
  const plain = await lessonFor({ mode: 'hint', moves, level: 3 });
  assert.notEqual(plain.lesson.title, 'Your plan: London System');
});

// Feedback 9dcd5db9: after 1.d4 d5 the plan advice repeated the set-up's general rule and said nothing about the board.
test('a plan move comes with what it does on this board and which Black moves could chase it', async () => {
  const { lesson } = await lessonFor({ mode: 'hint', moves: ['d4', 'd5'], strategy: 'london', level: 3 });
  assert.match(lesson.explanation, /Is f4 safe right now: which Black piece or pawn could attack it there\?/);
  assert.match(lesson.explanation, /Here, on f4 your bishop controls e5/);
  // …e5 and …g5 would attack it, but each just loses a pawn, so neither is named.
  assert.doesNotMatch(lesson.explanation, /…e5|…g5/);
});

test('only Black moves that do not simply lose the piece are named as chasers', () => {
  const fen = fenAfter('d4 d5 Bf4 Nf6 e3 e6 Nf3 c5 c3 Nc6');
  const facts = boardFacts(fen, new Chess(fen).move('Bd3'));
  assert.match(facts, /^Here, on d3 your bishop controls e4 and reaches 10 squares instead of 5\. Black could attack it there with …c4:/);
  assert.doesNotMatch(facts, /…Ne5/);
});

// The plan adapts to Black's moves: a reason whose premise is gone is not given, and the comment says which Black
// move changed it.
test('after …Kd7 the plan does not send your bishop at a castled king that is not coming', async () => {
  const { lesson } = await lessonFor({ mode: 'turn', moves: 'd4 c6 Bf4 b6 e3 d6 Nf3 Nf6 c3 Kd7'.split(' '), strategy: 'london' });
  assert.match(lesson.explanation, /bring your light-squared bishop from f1 to d3\..* Why it belongs to the plan, after Black’s …Kd7: Black’s king is on d7 and cannot castle short, so h7 is no target/);
  assert.doesNotMatch(lesson.explanation, /once Black castles short/);
});

test('plan reasons read the board: Black’s pawn on c5, Black’s bishop on the d3 diagonal', () => {
  const choiceFor = async (moves, best, cp) => {
    const fen = fenAfter(moves);
    return (await strategyChoice(fen, analysisOf(fen, [[best, cp]]), 'london')).choice;
  };
  return Promise.all([
    choiceFor('d4 d5 Bf4 Nf6 e3 c5 Nf3 Nc6', 'c3', 30).then(c => assert.match(c.text, /Why it belongs to the plan: Black’s pawn on c5 is hitting your pawn on d4: with c3, if Black takes on d4 you take back with a pawn/)),
    choiceFor('d4 d5 Bf4 Nf6 e3 Bf5 Nf3 e6 c3 Bd6', 'Bd3', 30).then(c => assert.match(c.text, /Black’s bishop on f5 is on the same diagonal: on d3 your bishop contests it/)),
  ]);
});

test('a skipped set-up step says what goes wrong, from the engine’s line', () => {
  const fen = fenAfter('d4 Nc6 Bf4 h5');
  const move = new Chess(fen).move('e3');
  const reply = new Chess(move.after).move('e5');
  const skipped = { move, loss: 170, line: { steps: [{ ...move, fen: move.after }, { ...reply, fen: reply.after }] } };
  assert.equal(waitReason(skipped), 'if you play it now, …e5 attacks your bishop on f4 (Stockfish rates it 1.7 pawns worse than the best move here)');
});

test('the plan says once that it has done its job when the queens come off', async () => {
  const traded = 'd4 d5 Bf4 Nf6 e3 c5 c3 Qb6 Qb3 Qxb3 axb3 Nc6';
  assert.match(planOff(fenAfter(traded), 'london'), /queens are off/);
  const now = await lessonFor({ mode: 'turn', moves: traded.split(' '), strategy: 'london' });
  assert.match(now.lesson.explanation, /^Your London System plan has done its job: the queens are off/);
  const next = await lessonFor({ mode: 'turn', moves: `${traded} Nf3 e6`.split(' '), strategy: 'london' });
  assert.doesNotMatch(next.lesson.explanation, /done its job|Your plan:/);
});

test('the London plan is off once your d-pawn is gone, the KIA h-pawn waits for a king on the kingside', () => {
  assert.match(planOff(fenAfter('d4 e5 dxe5 d6 exd6 Bxd6'), 'london'), /d-pawn, the base of the London set-up, is gone/);
  assert.equal(planOff(fenAfter('d4 d5'), 'london'), null);
  const long = fenAfter('Nf3 d5 g3 Nc6 Bg2 Bg4 O-O Qd7 d3 O-O-O Nbd2 e5 e4 f6 Re1 g6');
  assert.ok(!planMoves(long, 'kia').some(c => c.move.san === 'h4'));
  const short = fenAfter('Nf3 d5 g3 Nf6 Bg2 e6 O-O Be7 d3 O-O Nbd2 c5 e4 Nc6 Re1 b5');
  assert.ok(planMoves(short, 'kia').some(c => c.move.san === 'h4'));
});

test('no plan reason names a piece that is not there, whatever has left the board', () => {
  // Positions from games in many openings, plus each with one White piece removed: premises fail in every combination.
  const boards = JSON.parse(readFileSync(new URL('../eval/suite.games.json', import.meta.url))).filter(item => item.moves.length <= 30).map(item => item.fen);
  const has = (b, sq, type) => b.get(sq)?.type === type && b.get(sq).color === 'w';
  let checked = 0;
  for (const start of boards) {
    const variants = [start, ...new Chess(start).board().flat().filter(p => p?.color === 'w' && p.type !== 'k').map(p => { const b = new Chess(start); b.remove(p.square); return b.fen(); })];
    for (const fen of variants) for (const id of strategyIds) for (const { item, text } of planReasons(fen, id)) {
      const b = new Chess(fen);
      // Only steps the tutor could suggest on this board: the piece is where the step starts and the step is ready.
      const froms = [item.from].flat().filter(Boolean);
      if (froms.length && !froms.some(sq => has(b, sq, item.piece)) || item.ready && !item.ready(b)) continue;
      checked++;
      const where = `${id} ${item.idea} | ${text} | ${fen}`;
      for (const [, name, sq] of text.matchAll(/your (pawn|knight|bishop|rook|queen) on ([a-h][1-8])/g)) assert.ok(has(b, sq, name === 'knight' ? 'n' : name[0]), where);
      if (/g2 bishop/.test(text)) assert.ok(has(b, 'g2', 'b'), where);
      if (/your other bishop to d3/.test(text)) assert.ok(has(b, 'f1', 'b'), where);
      if (/diagonal for your other bishop/.test(text)) assert.ok(has(b, 'c1', 'b'), where);
      if (/d4 pawn/.test(text)) assert.ok(has(b, 'd4', 'p'), where);
    }
  }
  assert.ok(checked > 1000);
});
