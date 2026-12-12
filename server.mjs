import http from 'node:http';
import { appendFileSync, mkdirSync, readFileSync, statfsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Chess } from 'chess.js';
import { analyse, engineLoad, queuedSearches, scoreValue } from './lib/engine.mjs';
import { guardLost } from './lib/coach.mjs';
import { gameFrom, lessonFor, LessonRequestError, needsModel } from './lib/lesson.mjs';
import { maiaAvailable, maiaMove, maiaRatings } from './lib/maia.mjs';
import { opponentList, ratingSummary, recordGame } from './lib/rating.mjs';
import { strategyCatalogue } from './lib/strategy.mjs';
import { taughtList } from './lib/middlegame.mjs';
import { full, prune } from './lib/records.mjs';

try { process.loadEnvFile(fileURLToPath(new URL('.env', import.meta.url))); } catch (error) { if (error.code !== 'ENOENT') throw error; }
const port = Number(process.env.PORT || 3000), host = process.env.HOST || '127.0.0.1';
const analyticsHost = 'chess.genaisolutions.net';
const contentSecurityPolicy = "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
const files = new Map([
  ['/favicon.svg', ['public/favicon.svg', 'image/svg+xml']],
  ['/', ['public/index.html', 'text/html']], ['/how', ['public/how.html', 'text/html']], ['/privacy', ['public/privacy.html', 'text/html']],
  ['/app.js', ['public/app.js', 'text/javascript']],
  ['/analytics.js', ['public/analytics.js', 'text/javascript']],
  ['/style.css', ['public/style.css', 'text/css']], ['/chess.js', ['node_modules/chess.js/dist/esm/chess.js', 'text/javascript']],
]);
const cache = new Map();
async function cachedAnalysis(fen, rootMove) {
  const key = rootMove ? `${fen}:${rootMove}` : fen;
  if (!cache.has(key)) {
    if (cache.size >= 80) cache.delete(cache.keys().next().value);
    cache.set(key, analyse(fen, { rootMove }).catch(error => { cache.delete(key); throw error; }));
  }
  return cache.get(key);
}
// Addresses the app is served under besides its own http:// one, such as a tailnet URL and a public domain, comma-separated.
const publicOrigins = new Set((process.env.CHESS_PUBLIC_ORIGIN || '').split(',').map(origin => origin.trim()).filter(Boolean));

// Per-visitor limits, so one visitor or script cannot keep the engine from everyone else or fill the disk.
// Behind Cloudflare every request arrives from the local tunnel, and CF-Connecting-IP names the visitor.
const limits = { analysis: [60, 60_000], history: [120, 60_000], feedback: [5, 600_000] };
const counters = new Map();
function overLimit(req, kind) {
  const [max, windowMs] = limits[kind], now = Date.now();
  const key = `${kind}:${req.headers['cf-connecting-ip'] || req.socket.remoteAddress}`;
  if (counters.size > 10000) for (const [k, entry] of counters) if (entry.reset <= now) counters.delete(k);
  let entry = counters.get(key);
  if (!entry || entry.reset <= now) counters.set(key, entry = { count: 0, reset: now + windowMs });
  return ++entry.count > max;
}

// The game log and the feedback inbox work as rolling windows, so they never fill the disk: records older than
// CHESS_RETENTION_DAYS (365 by default) are deleted at startup and daily, and a file that reaches its size limit
// loses its oldest records until it is back to 80% of it. The privacy page (public/privacy.html) promises this.
const historyFile = new URL('./game-history.txt', import.meta.url), feedbackDir = new URL('./feedback/', import.meta.url);
const feedbackFile = new URL('inbox.jsonl', feedbackDir), usageFile = new URL('./usage.jsonl', import.meta.url);
const records = {
  usage: { file: usageFile, maxBytes: 2 * 2 ** 20, timeOf: line => { try { return Date.parse(JSON.parse(line).hour); } catch { return NaN; } } },
  history: { file: historyFile, maxBytes: 50 * 2 ** 20, timeOf: line => Date.parse(line.slice(1, line.indexOf(']'))) },
  feedback: { file: feedbackFile, maxBytes: 5 * 2 ** 20, timeOf: line => { try { return Date.parse(JSON.parse(line).at); } catch { return NaN; } } },
};
function pruneRecords() {
  for (const record of Object.values(records)) {
    try { prune(record); } catch (error) { console.error(`Could not prune ${record.file.pathname}: ${error.message}`); }
  }
}
pruneRecords();
setInterval(pruneRecords, 86_400_000).unref();

// Engine load per hour (lib/engine.mjs) for the usage report: finished hours are appended to usage.jsonl, which holds
// only counts and wait times, so restarts and deploys do not lose the history.
function readLines(file) { try { return readFileSync(file, 'utf8').split('\n').filter(Boolean); } catch { return []; } }
const usageLines = () => readLines(usageFile).flatMap(line => { try { return [JSON.parse(line)]; } catch { return []; } });
let lastSavedHour = usageLines().at(-1)?.hour ?? '';
function saveUsage() {
  const current = new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000).toISOString();
  const finished = engineLoad().hours.filter(entry => entry.hour > lastSavedHour && entry.hour < current);
  if (!finished.length) return;
  try { appendFileSync(usageFile, finished.map(entry => JSON.stringify(entry) + '\n').join(''), 'utf8'); lastSavedHour = finished.at(-1).hour; }
  catch (error) { console.error(`Could not save usage figures: ${error.message}`); }
}
setInterval(saveUsage, 600_000).unref();
// Games per day and the most games in one hour, from the game log, for the last 30 days.
function gameCounts() {
  const days = new Map(), since = Date.now() - 30 * 86_400_000;
  for (const line of readLines(historyFile)) {
    const at = line.slice(1, line.indexOf(']')), id = line.match(/\] Game (\S+) /)?.[1];
    if (!id || !(Date.parse(at) >= since)) continue;
    const day = at.slice(0, 10), hour = at.slice(11, 13);
    if (!days.has(day)) days.set(day, { games: new Set(), hours: new Map() });
    const entry = days.get(day);
    entry.games.add(id);
    if (!entry.hours.has(hour)) entry.hours.set(hour, new Set());
    entry.hours.get(hour).add(id);
  }
  return [...days].sort().map(([day, { games, hours }]) => ({ day, games: games.size, busiestHourGames: Math.max(...[...hours.values()].map(set => set.size)) }));
}

// For an uptime monitor: "low" when less than 10% of the app's disk is free (the README's Deploying section).
function diskStatus() {
  try { const { bavail, blocks } = statfsSync(fileURLToPath(new URL('.', import.meta.url))); return bavail / blocks < 0.1 ? 'low' : 'ok'; } catch { return 'unknown'; }
}

let active = 0;
const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Security-Policy', contentSecurityPolicy);
  const json = (status, value) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(value)); };
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (req.method === 'GET' && url.pathname === '/api/status') return json(200, { disk: diskStatus(), queued: queuedSearches(), configured: Boolean(process.env.OPENAI_API_KEY_CHESS_TUTOR || process.env.OPENAI_API_KEY || process.env.LLM_PROVIDER === 'compatible'), maia: maiaAvailable() ? maiaRatings : [], opponents: opponentList(maiaAvailable() ? maiaRatings : []), strategies: strategyCatalogue(), model: process.env.LLM_MODEL || 'gpt-4.1-mini', auditModel: process.env.LLM_AUDIT_MODEL || process.env.LLM_MODEL || 'gpt-4.1-mini' });
    // The usage report (scripts/usage.mjs), for the owner only: requests through Cloudflare always carry
    // CF-Connecting-IP, so this answers only on the tailnet or the host itself.
    if (req.method === 'GET' && url.pathname === '/api/usage') {
      if (req.headers['cf-connecting-ip']) return json(404, { error: 'Not found.' });
      saveUsage();
      const load = engineLoad(), saved = usageLines().slice(-24 * 30);
      return json(200, { engines: load.engines, running: load.running, queued: load.queued, disk: diskStatus(),
        hours: [...saved, ...load.hours.filter(entry => entry.hour > (saved.at(-1)?.hour ?? ''))], games: gameCounts() });
    }
    if (req.method === 'GET' && files.has(url.pathname)) {
      const [file, mime] = files.get(url.pathname), content = await readFile(new URL(file, import.meta.url));
      if (mime === 'text/html' && url.hostname === analyticsHost) {
        res.setHeader('Content-Security-Policy', contentSecurityPolicy
          .replace("script-src 'self'", "script-src 'self' https://cloud.umami.is")
          .replace("connect-src 'self'", "connect-src 'self' https://gateway.umami.is"));
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(content.toString('utf8').replace('</head>', '<script defer src="/analytics.js"></script></head>'));
      }
      res.writeHead(200, { 'Content-Type': mime + '; charset=utf-8' }); return res.end(content);
    }
    if (req.method !== 'POST' || !['/api/play', '/api/tutor', '/api/history', '/api/rating', '/api/feedback'].includes(url.pathname)) return json(404, { error: 'Not found.' });
    if (req.headers.origin && req.headers.origin !== `http://${req.headers.host}` && !publicOrigins.has(req.headers.origin)) return json(403, { error: 'Origin rejected.' });
    if (!req.headers['content-type']?.startsWith('application/json')) return json(415, { error: 'JSON required.' });
    const kind = url.pathname === '/api/history' ? 'history' : url.pathname === '/api/feedback' ? 'feedback' : 'analysis';
    if (overLimit(req, kind)) return json(429, { error: kind === 'feedback' ? 'Thanks: that is enough reports for now. Please try again later.' : 'Too many requests. Please wait a minute and retry.' });
    // Requests beyond the engine pool wait in its queue (lib/engine.mjs) rather than being turned away; only a pile-up
    // far beyond normal play is refused.
    if (active >= 12 && kind === 'analysis') return json(429, { error: 'The tutor is busy. Please retry in a moment.' });
    // A rating request carries the player's record from their browser, up to 500 games.
    const sizeLimit = url.pathname === '/api/rating' ? 160000 : 24000;
    let input = '';
    for await (const chunk of req) { input += chunk; if (input.length > sizeLimit) return json(413, { error: 'Request too large.' }); }
    let data, game;
    try { data = JSON.parse(input); game = gameFrom(data.moves); } catch { return json(400, { error: 'Invalid game history.' }); }
    if (url.pathname === '/api/history') {
      if (typeof data.gameId !== 'string' || !/^[\da-f-]{36}$/i.test(data.gameId) ||
          !['start', 'move', 'undo', 'tutor', 'variation', 'question', 'answer', 'result', 'tutor-request', 'tutor-skip', 'tutor-error'].includes(data.event) || !Number.isSafeInteger(data.sequence)) return json(400, { error: 'Invalid history event.' });
      const occurredAt = typeof data.occurredAt === 'string' && Number.isFinite(Date.parse(data.occurredAt))
        ? new Date(data.occurredAt).toISOString() : undefined;
      const note = data.note && typeof data.note === 'object' && !Array.isArray(data.note)
        ? { ...data.note, occurredAt }
        : typeof data.note === 'string' ? data.note.slice(0, 10000) : '';
      const line = `[${new Date().toISOString()}] Game ${data.gameId} #${data.sequence} ${data.event} | ${game.history().join(' ') || '(starting position)'}${note ? ' | ' + JSON.stringify(note) : ''}\n`;
      const file = historyFile;
      if (full(records.history)) prune(records.history);
      try {
        if (data.retry === true) {
          const previous = readFileSync(file, { encoding: 'utf8', flag: 'a+' });
          const marker = ` Game ${data.gameId} #${data.sequence} `;
          if (previous.split('\n').some(entry => entry.slice(entry.indexOf(']') + 1).startsWith(marker))) {
            return json(200, { saved: true });
          }
        }
        appendFileSync(file, line, 'utf8');
      } catch (error) {
        return json(500, { error: `Could not write the local history file (${error.code || 'write error'}).` });
      }
      return json(200, { saved: true });
    }
    // "Not helpful" and "Somewhat helpful" reports on a tutor message: one JSON line each in feedback/inbox.jsonl, for review later with
    // `npm run feedback`, which replays the position through the same code.
    if (url.pathname === '/api/feedback') {
      const text = (value, limit) => typeof value === 'string' ? value.slice(0, limit) : '';
      const lesson = data.lesson && typeof data.lesson === 'object' ? data.lesson : {};
      const context = data.context && typeof data.context === 'object' && !Array.isArray(data.context) ? data.context : {};
      if (!text(lesson.explanation, 1) && !text(lesson.question, 1)) return json(400, { error: 'Nothing to report.' });
      const report = {
        id: crypto.randomUUID(), at: new Date().toISOString(),
        gameId: /^[\da-f-]{36}$/i.test(data.gameId ?? '') ? data.gameId : null,
        moves: game.history(), fen: game.fen(),
        mode: text(context.mode, 20) || null, strategy: text(context.strategy, 20) || null, level: Number.isSafeInteger(context.level) ? context.level : null, automatic: context.automatic === true,
        // The middlegame lessons the game had already had, so a replay (scripts/feedback.mjs) gives the same comment.
        ...(Array.isArray(context.taught) && { taught: taughtList(context.taught).map(entry => `${entry.key}@${entry.at}`) }),
        title: text(lesson.title, 300), explanation: text(lesson.explanation, 10000), question: text(lesson.question, 1000),
        // "not": the message missed; "somewhat": understood, but it could be more educational.
        rating: data.rating === 'somewhat' ? 'somewhat' : 'not',
        comment: text(data.comment, 2000).trim(),
        // The browser's random number (senderId in public/app.js), to tell one sender's reports from another's.
        sender: /^[\da-f-]{36}$/i.test(data.sender ?? '') ? data.sender : null,
      };
      if (full(records.feedback)) prune(records.feedback);
      try {
        mkdirSync(feedbackDir, { recursive: true });
        appendFileSync(feedbackFile, JSON.stringify(report) + '\n', 'utf8');
      } catch (error) {
        return json(500, { error: `Could not save the report (${error.code || 'write error'}).` });
      }
      return json(200, { saved: true, id: report.id });
    }
    // The rating record lives in the player's browser (lib/rating.mjs): it comes with the request, and the updated one
    // goes back. `summaryOnly` asks for the menu's summary of a record.
    if (url.pathname === '/api/rating' && data.summaryOnly === true) return json(200, ratingSummary(data.record));
    if (url.pathname === '/api/rating') {
      if (typeof data.gameId !== 'string' || !/^[\da-f-]{36}$/i.test(data.gameId) || !Array.isArray(data.opponents) || data.opponents.length > 10
        || !data.opponents.every(id => typeof id === 'string' && id.length <= 20) || !Number.isSafeInteger(data.takebacks) || data.takebacks < 0) return json(400, { error: 'Invalid rating request.' });
      const result = recordGame({ gameId: data.gameId, moves: data.moves, opponents: data.opponents, takebacks: data.takebacks, record: data.record }, maiaAvailable() ? maiaRatings : []);
      return json(200, { ...result, summary: ratingSummary(result.record) });
    }
    // The parked features that call a model (CLAUDE.md, "Parked features") are refused unless TUTOR_MODEL_FEATURES=on,
    // so a key left in .env cannot be spent by visitors.
    if (url.pathname === '/api/tutor' && process.env.TUTOR_MODEL_FEATURES !== 'on' && needsModel(data)) {
      return json(400, { error: 'This tutor feature is switched off on this server.' });
    }
    // The game review is the one request that needs a finished game.
    if (game.isGameOver() && !(url.pathname === '/api/tutor' && data.mode === 'summary')) return json(400, { error: 'This game has ended. Start a new game to continue learning.' });
    active++;
    try {
      if (url.pathname === '/api/play') {
        if (game.turn() !== 'b') return json(400, { error: 'It is your turn.' });
        const before = gameFrom(data.moves.slice(0, -1));
        const played = game.history({ verbose: true }).at(-1);
        const uci = played.from + played.to + (played.promotion || '');
        const best = await cachedAnalysis(before.fen());
        const chosen = best.variations.find(v => v.steps[0].uci === uci) || (await cachedAnalysis(before.fen(), uci)).variations[0];
        const loss = Math.max(0, scoreValue(best.variations[0].score) - scoreValue(chosen.score));
        const line = chosen.steps.slice(1);
        const recap = line.map(m => (m.color === 'b' ? 'Black ' : 'White ') + m.san).join(', ');
        let coaching = null;
        if (loss > 150 && chosen.score.type === 'mate' && chosen.score.value < 0 && recap) {
          coaching = { title: 'Black has a forced mate.', explanation: `Stockfish found a mating line starting with ${recap}. Try another move or watch the line.` };
        } else if (loss > 150 && !played.captured) {
          // End on White’s reply so a last-ply Black capture cannot inflate the loss.
          const settled = line.at(-1)?.color === 'b' ? line.slice(0, -1) : line;
          if (settled.length) {
            const values = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
            const material = fen => new Chess(fen).board().flat().reduce((balance, piece) =>
              balance + (piece ? values[piece.type] * (piece.color === 'w' ? 1 : -1) : 0), 0);
            const deficit = material(played.after) - material(settled.at(-1).fen);
            if (deficit >= 1) {
              const first = settled[0], recapture = settled[1], followUp = settled[2];
              const names = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen' };
              const evenExchange = first?.captured && recapture?.captured && recapture.to === first.to
                && material(recapture.fen) === material(played.after);
              const singleLoss = evenExchange && followUp?.captured && !settled.slice(3).some(move => move.captured)
                && deficit === values[followUp.captured];
              coaching = { title: 'This line loses material.', explanation: singleLoss
                ? `After Black’s ${first.san} and your ${recapture.san}, the exchange is even. Black then plays ${followUp.san}, winning your ${names[followUp.captured]} on ${followUp.to} in this line.`
                : `In Stockfish’s line, ${settled.map(move => (move.color === 'b' ? 'Black ' : 'White ') + move.san).join(', ')}. White comes out ${deficit} material ${deficit === 1 ? 'point' : 'points'} worse than before the line.` };
              // Say what the move gave up, so the warning can be checked on the board and not only believed.
              const cause = guardLost(played, first);
              if (cause) coaching.explanation = `${played.san} lets Black take your ${names[first.captured]} on ${first.to}. Why: ${cause} ${coaching.explanation}`;
            }
          }
        }
        // A human-like opponent at the chosen rating when Maia is installed; otherwise, or if it fails,
        // reduced-strength Stockfish.
        const rating = Number(String(data.opponent || '').match(/^maia-(\d{4})$/)?.[1]);
        let uciMove = null, opponent = 'stockfish';
        if (maiaRatings.includes(rating) && maiaAvailable()) {
          try {
            const history = game.history({ verbose: true }).map(move => move.from + move.to + (move.promotion || ''));
            uciMove = await maiaMove(history, { rating });
            if (!game.moves({ verbose: true }).some(move => move.from + move.to + (move.promotion || '') === uciMove)) uciMove = null;
            else opponent = `maia-${rating}`;
          } catch { uciMove = null; }
        }
        if (!uciMove) uciMove = (await analyse(game.fen(), { strength: 0 })).bestmove;
        const responseMove = game.move({ from: uciMove.slice(0, 2), to: uciMove.slice(2, 4), promotion: uciMove[4] });
        return json(200, { reply: responseMove.san, opponent, coaching, feedback: { loss, sound: loss <= 80, phase: data.moves.length <= 20 ? 'opening' : 'middlegame' } });
      }
      try {
        return json(200, await lessonFor(data, cachedAnalysis));
      } catch (error) {
        if (error instanceof LessonRequestError) return json(400, { error: error.message });
        throw error;
      }
    } finally { active--; }
  } catch (error) {
    json(502, { error: error.name === 'TimeoutError' ? 'The tutor took too long. Your game is saved; please retry.' : error.message === 'fetch failed' ? 'Cannot reach the model provider. Check the server connection.' : error.message });
  }
});
server.listen(port, host, () => console.log(`Chess tutor: http://${host}:${port}`));
