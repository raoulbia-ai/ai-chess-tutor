import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { Chess } from 'chess.js';

const directory = fileURLToPath(new URL('../node_modules/stockfish/bin/', import.meta.url));
// A small pool of Stockfish processes, so several players' searches run at once instead of queueing behind each
// other. CHESS_ENGINES sets the size; by default one per core, keeping a core free for the server and Maia, at most 3.
const poolSize = Math.max(1, Number(process.env.CHESS_ENGINES) || Math.min(3, availableParallelism() - 1));
const slots = Array.from({ length: poolSize }, () => ({ worker: null, busy: false }));
const waiting = [];
// How long one search may take before the process is replaced. CI raises it: shared runners can be much slower.
const searchTimeout = Number(process.env.CHESS_ENGINE_TIMEOUT_MS) || 20000;
// A few positions (usually one-sided ones) make the last depth take very long. After this much of the limit, the lines
// found so far are used: they are only slightly shallower, and the player gets an answer instead of an error.
const enoughTime = searchTimeout * 0.25;

// Each search runs on the first free process; the rest wait in order. Processes stay running between searches, and
// each search starts with a cleared hash, so any process gives the same result as a newly started engine.
// Defaults match the tutor's original settings: depth 16, three lines, six plies per line.
export function analyse(fen, { rootMove, strength, depth, multipv, plies } = {}) {
  return new Promise((resolve, reject) => {
    waiting.push({ fen, options: { rootMove, strength, depth, multipv, plies }, resolve, reject, queuedAt: Date.now() });
    dispatch();
  });
}
function dispatch() {
  for (const slot of slots) {
    if (slot.busy || !waiting.length) continue;
    const { fen, options, resolve, reject, queuedAt } = waiting.shift();
    slot.busy = true;
    noteWait(Date.now() - queuedAt);
    search(slot, fen, options).then(resolve, reject).finally(() => { slot.busy = false; dispatch(); });
  }
}

// Load figures for the usage report (scripts/usage.mjs): per clock hour, how many searches ran, how long they waited
// for a free engine, and the longest queue. Kept in memory for 48 hours; the server writes finished hours to
// usage.jsonl. A search that waits is one more player kept waiting, so long waits mean the VM is too small.
const hours = new Map();
function noteWait(waitMs) {
  const hour = Math.floor(Date.now() / 3_600_000) * 3_600_000;
  let entry = hours.get(hour);
  if (!entry) {
    hours.set(hour, entry = { searches: 0, waits: [], maxQueued: 0 });
    for (const key of hours.keys()) if (key < hour - 48 * 3_600_000) hours.delete(key);
  }
  entry.searches++;
  if (entry.waits.length < 20000) entry.waits.push(waitMs);
  entry.maxQueued = Math.max(entry.maxQueued, waiting.length);
}
export function queuedSearches() { return waiting.length; }
export function engineLoad() {
  return {
    engines: poolSize, running: slots.filter(slot => slot.busy).length, queued: waiting.length,
    hours: [...hours].sort((a, b) => a[0] - b[0]).map(([hour, { searches, waits, maxQueued }]) => {
      const sorted = [...waits].sort((a, b) => a - b), at = share => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? 0;
      return { hour: new Date(hour).toISOString(), searches, avgWaitMs: Math.round(sorted.reduce((sum, wait) => sum + wait, 0) / (sorted.length || 1)), p95WaitMs: at(0.95), maxWaitMs: sorted.at(-1) ?? 0, maxQueued };
    }),
  };
}

function startWorker(slot) {
  const file = readdirSync(directory).find(name => /lite-single.*\.js$/.test(name));
  if (!file) throw new Error('Stockfish lite engine is missing. Run npm install.');
  const child = spawn(process.execPath, [join(directory, file)], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  const state = { child, buffer: '', ready: null, job: null, alive: true };
  state.ready = new Promise((resolve, reject) => { state.onUciOk = resolve; state.onStartError = reject; });
  const fail = message => {
    if (!state.alive) return;
    state.alive = false;
    if (slot.worker === state) slot.worker = null;
    state.onStartError(new Error(message));
    state.job?.finish(new Error(message));
  };
  child.on('error', () => fail('Could not start Stockfish.'));
  child.on('exit', () => fail('Stockfish stopped unexpectedly.'));
  child.stdin.on('error', () => {});
  child.stderr.on('data', () => {});
  child.stdout.on('data', data => {
    state.buffer += data.toString();
    let end;
    while ((end = state.buffer.indexOf('\n')) >= 0) {
      const line = state.buffer.slice(0, end).trim(); state.buffer = state.buffer.slice(end + 1);
      if (line === 'uciok') state.onUciOk();
      else state.job?.onLine(line);
    }
  });
  state.send = command => { if (state.alive && child.stdin.writable) child.stdin.write(command + '\n'); };
  state.send('uci');
  return state;
}

async function search(slot, fen, { rootMove, strength, depth, multipv, plies }) {
  if (!slot.worker) {
    slot.worker = startWorker(slot);
    await slot.worker.ready;
    slot.worker.send('setoption name Threads value 1'); slot.worker.send('setoption name Hash value 16');
  }
  const engine = slot.worker;
  const lineCount = multipv ?? (rootMove || strength !== undefined ? 1 : 3);
  const searchDepth = depth ?? (strength !== undefined ? 7 : 16);
  const pvLength = plies ?? 6;
  return new Promise((resolve, reject) => {
    const lines = new Map();
    let done = false;
    const collect = bestmove => {
      // A search cut short can hold the same first move at two depths: keep the better-ranked one.
      const seen = new Set();
      const variations = [...lines.entries()].sort((a, b) => a[0] - b[0]).filter(([, { moves }]) => !seen.has(moves[0]) && seen.add(moves[0])).map(([, variation]) => {
        const game = new Chess(fen), steps = [];
        for (const uci of variation.moves) {
          try {
            const move = game.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
            steps.push({ uci, san: move.san, color: move.color, piece: move.piece, from: move.from, to: move.to, captured: move.captured || null, fen: game.fen() });
          } catch { break; }
        }
        return { score: variation.score, steps };
      }).filter(v => v.steps.length);
      return { bestmove: bestmove ?? variations[0]?.steps[0].uci, variations };
    };
    // This engine build does not read commands while it searches, so a search is ended by replacing the process.
    const replace = () => { engine.alive = false; if (slot.worker === engine) slot.worker = null; engine.child.kill(); };
    const early = setTimeout(() => {
      const result = lines.has(1) ? collect() : null;
      if (result?.variations.length) { replace(); job.finish(null, result); }
    }, enoughTime);
    const timer = setTimeout(() => { replace(); job.finish(new Error('Engine analysis timed out. Please retry.')); }, searchTimeout);
    const job = {
      finish(error, result) {
        if (done) return;
        done = true; clearTimeout(early); clearTimeout(timer); engine.job = null;
        error ? reject(error) : resolve(result);
      },
      onLine(line) {
        if (line === 'readyok') {
          engine.send(`position fen ${fen}`);
          engine.send(`go depth ${searchDepth}${rootMove ? ' searchmoves ' + rootMove : ''}`);
        } else if (line.startsWith('info ') && line.includes(' pv ') && !/bound/.test(line)) {
          const score = line.match(/score (cp|mate) (-?\d+)/), pv = line.split(' pv ')[1]?.split(' ');
          if (score && pv) lines.set(Number(line.match(/multipv (\d+)/)?.[1] || 1), { score: { type: score[1], value: Number(score[2]) }, moves: pv.slice(0, pvLength) });
        } else if (line.startsWith('bestmove ')) {
          job.finish(null, collect(line.split(' ')[1]));
        }
      },
    };
    engine.job = job;
    // A fresh game clears the hash, so each search gives the same result as a newly started engine.
    engine.send('ucinewgame');
    engine.send(`setoption name MultiPV value ${lineCount}`);
    engine.send(`setoption name Skill Level value ${strength ?? 20}`);
    engine.send('isready');
  });
}

export function scoreValue(score) {
  return score.type === 'mate' ? (score.value > 0 ? 100000 - score.value : -100000 - score.value) : score.value;
}

// Lets scripts such as the evaluation suite exit without waiting for the engine processes.
export function stopEngine() {
  for (const slot of slots) if (slot.worker) { slot.worker.alive = false; slot.worker.child.kill(); slot.worker = null; }
  for (const stop of stopHooks) stop();
}
// Helper engines (the classical evaluation) register here so one call stops them all.
const stopHooks = new Set();
export function onStopEngine(stop) { stopHooks.add(stop); }
