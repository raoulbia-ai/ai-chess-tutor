import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { boardFacts, planMoves, planReview, strategyCatalogue, strategyChoice, strategyId, stepStatus } from '../lib/strategy.mjs';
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
  assert.match(close.choice.text, /^Your plan: the next step in your London System set-up is to bring your dark-squared bishop out to f4\. Here, on f4 your bishop controls e5 and reaches 9 squares instead of 5\. Why it belongs to the plan: /);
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
