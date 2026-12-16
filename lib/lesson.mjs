import { Chess } from 'chess.js';
import { analyse } from './engine.mjs';
import { narrate } from './tutor.mjs';
import { planNow, turnComment } from './coach.mjs';
import { hintLesson, hintLevels } from './hints.mjs';
import { gameSummary } from './summary.mjs';
import { planOff, strategyId, strategyName } from './strategy.mjs';
import { middlegame, taughtList } from './middlegame.mjs';

export const tutorModes = ['hint', 'explain', 'review', 'demonstrate', 'question', 'turn', 'assess', 'summary'];

// Whether a tutor request calls the model. Turn comments, hints and the game review are built from the engine
// analysis unless TUTOR_TURN_COMMENTARY or TUTOR_HINTS is set to model; every other mode goes through narrate().
export function needsModel(data) {
  if (data?.mode === 'turn') return process.env.TUTOR_TURN_COMMENTARY === 'model';
  if (data?.mode === 'hint') return process.env.TUTOR_HINTS === 'model';
  return data?.mode !== 'summary';
}

// A request the learner can fix (wrong mode, not their turn). The server turns it into an HTTP 400.
export class LessonRequestError extends Error {}

export function gameFrom(moves, startFen) {
  if (!Array.isArray(moves) || moves.length > 500 || !moves.every(m => typeof m === 'string' && m.length <= 12)) throw new Error('Invalid game history.');
  const game = new Chess(startFen);
  for (const move of moves) game.move(move);
  return game;
}

// Builds the context narrate() needs for one tutor request, so the server and the evaluation suite share it.
// `analysis(fen, rootMove)` returns engine analysis; the server passes a cached version.
// `startFen` lets the evaluation suite start from a puzzle position; the server never passes it.
export async function buildLessonContext(data, analysis = (fen, rootMove) => analyse(fen, { rootMove }), { startFen } = {}) {
  const game = gameFrom(data.moves, startFen);
  if (!tutorModes.includes(data.mode)) throw new LessonRequestError('Unknown tutoring mode.');
  const opponentMove = data.mode === 'assess' ? game.history({ verbose: true }).at(-1) : undefined;
  if (data.mode === 'assess' && opponentMove?.color !== 'b') throw new LessonRequestError('Wait for Black’s reply first.');
  let turnEvidence;
  if (data.mode === 'turn') {
    if (game.turn() !== 'w' || data.moves.length < 2) throw new LessonRequestError('Wait for Black’s reply first.');
    const [white, black] = game.history({ verbose: true }).slice(-2);
    const uci = white.from + white.to + (white.promotion || '');
    const prior = await analysis(white.before);
    const chosen = prior.variations.find(v => v.steps[0].uci === uci) || (await analysis(white.before, uci)).variations[0];
    turnEvidence = { white, black, whiteContinuation: chosen, alternative: prior.variations[0] };
  }
  let root = game, played = null;
  if (data.mode === 'review') {
    const count = game.turn() === 'w' ? 2 : 1;
    if (data.moves.length < count) throw new LessonRequestError('Make a move first.');
    root = gameFrom(data.moves.slice(0, -count), startFen); played = data.moves[data.moves.length - count];
  }
  const rootAnalysis = await analysis(root.fen());
  let selected = rootAnalysis.variations[0];
  if (data.candidate) {
    const temp = new Chess(root.fen()); let move;
    try { move = temp.move(String(data.candidate)); } catch { throw new LessonRequestError('That alternative is not legal here. Use notation such as Nf3 or e2e4.'); }
    const uci = move.from + move.to + (move.promotion || '');
    selected = rootAnalysis.variations.find(v => v.steps[0].uci === uci) || (await analysis(root.fen(), uci)).variations[0];
  }
  let playedLine = null;
  if (played) {
    const temp = new Chess(root.fen()), move = temp.move(played), uci = move.from + move.to + (move.promotion || '');
    playedLine = rootAnalysis.variations.find(v => v.steps[0].uci === uci) || (await analysis(root.fen(), uci)).variations[0];
  }
  const segment = (line, label, limit = 4) => line.steps.slice(0, limit).map((step, i) => ({
    ...step, before: i ? line.steps[i - 1].fen : root.fen(), label,
  }));
  const sameMove = playedLine?.steps[0].uci === selected.steps[0].uci;
  const demonstration = data.mode === 'review'
    ? sameMove ? segment(playedLine, 'Your move matches the engine suggestion')
      : [...segment(playedLine, 'Your move and a possible reply', 3), ...segment(selected, 'Engine suggestion from the same position', 3)]
    : ['demonstrate', 'explain'].includes(data.mode) ? segment(selected, 'Possible continuation') : [];
  const actualGameHistory = game.history({ verbose: true }).map(({ color, san, from, to }) => ({ color, san, from, to }));
  const latestLearnerMove = actualGameHistory.findLast(move => move.color === 'w') || null;
  const context = { mode: data.mode, turnEvidence, opponentMove, automatic: data.automatic === true, position: root.fen(), board: root.board().flat().filter(Boolean), history: root.history(), actualGameHistory, latestLearnerMove, played, playedLine,
    lines: rootAnalysis.variations, selected, demonstration, question: String(data.question || '').slice(0, 700), focus: String(data.focus || 'Notice threats and protect pieces').slice(0, 150) };
  return { context, root, demonstration, sameMove };
}

// The first two hint levels (where to look, then the answer and the rule) as bullets, without the ones the turn
// comment already says. `hint` is the hint for the same position.
function guidance({ levels, insights }, said) {
  const key = bullet => bullet.replace(/^• /, '').split(/[.:]/)[0].trim();
  const [ask, answer] = levels.slice(0, 2).map(level => level.split('\n'));
  if (!ask) return '';
  const kind = insights?.[0]?.kind;
  // The comment already says the move wins something and why: the hint's questions would only repeat it.
  const best = insights?.[0]?.evidence?.best;
  if (best && said.includes(`${best} wins it`)) return '';
  // When the comment already gives the plan, a question whose answer is on screen adds nothing (it is the last one).
  const told = kind === 'strategy' || (kind === 'plan' && answer.some(b => key(b).length > 8 && said.includes(key(b))));
  let shown = kind === 'strategy' ? ask.slice(0, -1) : [...(told ? ask.slice(0, -1) : ask), ...answer];
  // The comment names the recapture and counts it: only the other ways to take back are new.
  if (kind === 'recapture' && said.includes('you can recapture with')) shown = answer.filter(b => b.startsWith('• You can take back'));
  const pointed = bullet => { const piece = bullet.match(/^• Use (your .+)\.$/)?.[1]; return Boolean(piece && said.includes(piece)); };
  return shown.filter(b => b.startsWith('•') && key(b).length > 8 && !said.includes(key(b)) && !pointed(b)).join('\n');
}

// The comment's plan and the hint below it are worked out separately. When the hint has found something more urgent
// (a tactic, a threat) that calls for another move, it takes the plan's place, so the player is told one thing.
const urgent = { tactic: 'answer', win: 'answer', 'own threat': 'answer', threat: 'ask', pressure: 'ask' };
function urgentLead({ levels, insights }, planMove, planText = '') {
  const { kind, evidence } = insights?.[0] ?? {};
  if (!urgent[kind]) return null;
  // The plan's move is also the tactic: lead with the tactic, and keep the plan as the move's second point, so the
  // comment and Before you move describe one move the same way.
  if (evidence?.best === planMove) {
    // Only a tactic is a new point: a threat or a win the plan names already says the same thing.
    if (kind !== 'tactic' || !planText) return null;
    const bullets = levels[1].split('\n').map(b => b.replace(/^• /, '')).filter(b => !b.startsWith('Rule:'));
    return `${bullets.join(' ')} The same move has a second point: ${planText.startsWith('You can ') ? `it can ${planText.slice(8)}` : planText}`;
  }
  const bullets = levels[urgent[kind] === 'ask' ? 0 : 1].split('\n').map(b => b.replace(/^• /, '')).filter(b => !b.startsWith('Rule:'));
  return urgent[kind] === 'ask' ? `${bullets[0]} Why this comes first: a plan only works once Black’s attack is dealt with.`
    : `${bullets.join(' ')} Why this comes first: ${kind === 'win' ? 'extra material helps every plan that follows, and the chance may be gone next move'
      : 'a move Black has to answer gives Black no time, so quieter plans can wait'}.`;
}

// Hints about something that cannot wait: no middlegame lesson (lib/middlegame.mjs) next to these.
const pressing = ['mate', 'check', 'threat', 'win', 'tactic', 'recapture', 'pressure'];
const calmComment = ['trade', 'good idea', 'black idea', 'plan'];

// Produces the lesson the server returns for a tutor request.
export async function lessonFor(data, analysis = (fen, rootMove) => analyse(fen, { rootMove }), options = {}) {
  // The game's strategy (lib/strategy.mjs): the turn comment, the hint and the review follow it.
  const plan = { strategy: strategyId(data.strategy), evaluate: (fen, uci) => analysis(fen, uci), taughtKnown: Array.isArray(data.taught) };
  // What this game has already taught, kept by the browser and sent with each request.
  const taught = taughtList(data.taught);
  // Turn commentary comes from the analysis layer, without a model call. TUTOR_TURN_COMMENTARY=model restores the
  // earlier model-written version.
  if (data.mode === 'turn' && process.env.TUTOR_TURN_COMMENTARY !== 'model') {
    const game = gameFrom(data.moves, options.startFen);
    // Before the first move there is nothing to comment on yet, so the tutor opens with the plan's first step.
    if (!data.moves.length && game.turn() === 'w') {
      const explanation = await planNow(game.fen(), await analysis(game.fen()), plan);
      return { lesson: { title: 'Your move.', explanation, question: '', steps: [] }, root: game.fen(), demonstration: [], insights: [{ kind: 'plan' }] };
    }
    if (game.turn() !== 'w' || data.moves.length < 2) throw new LessonRequestError('Wait for Black’s reply first.');
    const played = game.history({ verbose: true });
    const [white, black] = played.slice(-2), prior = played.length >= 3 ? played.at(-3) : null;
    // The Black move before yours, so an exchange that started a move earlier is counted whole.
    const { insights, planText, planMove, ...lesson } = await turnComment({ white, black }, fen => analysis(fen), { ...plan, prior: prior?.color === 'b' ? prior : null });
    // Plan advice that repeats last turn's reads like the tutor is not looking. Say why it repeats instead: Black's
    // reply did not change it. Last turn's positions are already in the analysis cache, so this costs little.
    // A strategy step is new progress each turn, not a repeat.
    const hint = await hintLesson(game.fen(), fen => analysis(fen), { lastMove: black, whiteMove: white, ...plan }).catch(() => ({ levels: [] }));
    const lead = planText && urgentLead(hint, planMove, planText);
    if (lead) {
      lesson.explanation = lesson.explanation.replace(planText, () => lead);
      if (insights[0]?.kind === 'plan') lesson.title = hint.title;
    }
    else if (planText && !planText.startsWith('•') && !planText.startsWith('Your plan:') && data.moves.length >= 4) {
      const previous = gameFrom(data.moves.slice(0, -2), options.startFen).history({ verbose: true }).slice(-2);
      const before = previous.length === 2 && previous[0].color === 'w' ? await turnComment({ white: previous[0], black: previous[1] }, fen => analysis(fen), plan).catch(() => null) : null;
      const shape = text => text?.split(/[.:]/)[0].replace(/\b[a-h][1-8]\b/g, '#');
      if (before?.planText === planText) lesson.explanation += ' Same advice as last turn: Black’s reply did not change it, so it is still the best plan.';
      else if (before?.planText && shape(before.planText) === shape(planText)) lesson.explanation += ' This is the same idea as last turn, on a new square: the problem it answers is still on the board, so it still comes first.';
    }
    // The hint's questions and answers come with every comment, so the player gets the guidance without asking;
    // only the move itself waits for Show the move. Bullets that repeat the comment are left out.
    const guide = guidance(hint, lesson.explanation);
    const news = [];
    // Under a list of points, what follows is one more point.
    const add = text => { lesson.explanation += `${/(^|\n)•/.test(lesson.explanation) ? '\n• ' : ' '}${text}`; };
    const kind = hint.insights?.[0]?.kind;
    const quiet = Boolean(kind) && !pressing.includes(kind) && insights.every(i => calmComment.includes(i.kind));
    // The opening plan ended (its base pawn is gone, the queens came off): say so once, at the first quiet moment.
    const off = plan.taughtKnown && quiet && plan.strategy && !taught.some(t => t.id === 'plan-over') && planOff(game.fen(), plan.strategy);
    if (off) {
      add(`Your ${strategyName(plan.strategy)} plan has done its job: ${off}. From here, let the position tell you what to play for.`);
      news.push(`plan-over@${data.moves.length}`);
    }
    // The middlegame this game has reached: a new lesson about it, or how the move ahead belongs to one already given.
    const middle = plan.taughtKnown && data.moves.length >= 4 ? middlegame({ fen: game.fen(), previous: white.before, now: await analysis(game.fen()),
      planned: hint.insights?.[0]?.evidence?.best, taught, ply: data.moves.length, quiet, planGoesOn: kind === 'strategy' }) : null;
    if (middle?.link) add(middle.link);
    if (guide) lesson.explanation += `\n\nBefore you move:\n${guide}`;
    if (middle?.lesson) lesson.explanation += `\n\n${middle.lesson}`;
    news.push(...middle?.taught ?? []);
    return { lesson, root: game.fen(), demonstration: [], insights, taught: news };
  }
  // Hints come from the analysis layer too, in levels: questions, then the answer and a rule, then the move.
  // TUTOR_HINTS=model restores the earlier model-written hints.
  if (data.mode === 'hint' && process.env.TUTOR_HINTS !== 'model') {
    const game = gameFrom(data.moves, options.startFen);
    if (game.turn() !== 'w') throw new LessonRequestError('Wait for Black’s reply first.');
    const level = Math.min(hintLevels, Math.max(1, Math.round(Number(data.level)) || 1));
    const [whiteMove, lastMove] = game.history({ verbose: true }).slice(-2);
    const { title, levels, insights } = await hintLesson(game.fen(), fen => analysis(fen), { lastMove: lastMove ?? whiteMove, whiteMove: lastMove ? whiteMove : null, ...plan });
    // After a turn comment the questions and answers are already on screen: Show the move adds only the move.
    const shown = data.moveOnly === true && level === hintLevels ? levels.slice(-1) : levels.slice(0, level);
    const lesson = { title, explanation: shown.join('\n\n'), question: '', steps: [] };
    return { lesson, root: game.fen(), demonstration: [], insights, hint: { level, levels: hintLevels }, ...(options.allLevels && { levels }) };
  }
  // The end-of-game review: a quick engine pass over every move, without a model call.
  if (data.mode === 'summary') {
    const game = gameFrom(data.moves, options.startFen);
    if (!game.isGameOver()) throw new LessonRequestError('The game review is ready when the game is over.');
    // Moves you took back during the game: each is the move list before it plus the White move itself.
    const takebacks = (Array.isArray(data.takebacks) ? data.takebacks : []).slice(0, 40).filter(t => t && typeof t.san === 'string' && t.san.length <= 12 && Array.isArray(t.moves) && t.moves.length <= 500 && t.moves.every(m => typeof m === 'string' && m.length <= 12));
    const { explanation, mistakes, accuracy } = await gameSummary(data.moves, { startFen: options.startFen, takebacks, strategy: plan.strategy, taught });
    return { lesson: { title: 'Game review', explanation, question: '', steps: [] }, root: game.fen(), demonstration: [], insights: [{ kind: 'summary', evidence: { mistakes, accuracy } }] };
  }
  const { context, root, demonstration, sameMove } = await buildLessonContext(data, analysis, options);
  const lesson = await narrate(context);
  if (demonstration.length) lesson.explanation = data.mode === 'review'
    ? `Back before your move.${sameMove ? ' It matches the engine’s suggestion. Watch a possible continuation.' : ' Compare your move with an alternative. These replies are hypothetical.'}`
    : 'Watch this short line, then try the idea yourself.';
  return { lesson, root: root.fen(), demonstration };
}
