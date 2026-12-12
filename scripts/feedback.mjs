// Reviews the "Not helpful" and "Somewhat helpful" reports sent from the app (feedback/inbox.jsonl).
//   npm run feedback                 list each open report and replay it through the current code
//   npm run feedback -- --from <ssh host>   first copy new reports from the hosted app, over the read-only login that
//                                    deploy/feedback-ssh.sh sets up
//   npm run feedback -- --mine <id>   remember that the browser which sent this report is the owner's (feedback/mine.json)
//   npm run feedback -- --done <id> [note]   move a report to feedback/done.jsonl once it is dealt with
// Hints, turn comments and the game review come from the local engine, so replaying them is free. Answers written
// by the model are shown as reported, without a new model call.
import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { lessonFor } from '../lib/lesson.mjs';
import { stopEngine } from '../lib/engine.mjs';
import { stopClassical } from '../lib/positional.mjs';

const dir = fileURLToPath(new URL('../feedback/', import.meta.url));
const inbox = dir + 'inbox.jsonl', done = dir + 'done.jsonl';
const read = file => existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)) : [];
const reports = read(inbox);
// Who sent a report, as far as the browser's random number tells: you, or sender A, B… in order of first report.
const mineFile = dir + 'mine.json';
const mine = new Set(existsSync(mineFile) ? JSON.parse(readFileSync(mineFile, 'utf8')) : []);
function senderName(report) {
  if (!report.sender) return 'sender unknown';
  if (mine.has(report.sender)) return 'FROM YOU';
  const all = [...read(done), ...reports].filter(r => r.sender && !mine.has(r.sender)).sort((a, b) => a.at.localeCompare(b.at));
  const index = [...new Set(all.map(r => r.sender))].indexOf(report.sender), count = new Set(all.filter(r => r.sender === report.sender).map(r => r.id)).size;
  return `FROM SENDER ${index < 26 ? String.fromCharCode(65 + index) : index + 1}, not known to be you (${count} report${count === 1 ? '' : 's'})`;
}

const args = process.argv.slice(2);
if (args[0] === '--done') {
  const [, id, ...note] = args;
  const found = reports.filter(r => r.id === id || r.id.startsWith(id));
  if (found.length !== 1) { console.error(found.length ? `"${id}" matches ${found.length} reports.` : `No open report "${id}".`); process.exit(1); }
  appendFileSync(done, JSON.stringify({ ...found[0], resolvedAt: new Date().toISOString(), note: note.join(' ') }) + '\n');
  writeFileSync(inbox, reports.filter(r => r !== found[0]).map(r => JSON.stringify(r) + '\n').join(''));
  console.log(`Moved ${found[0].id} to done.`);
  process.exit(0);
}

if (args[0] === '--mine') {
  const found = [...reports, ...read(done)].filter(r => args[1] && r.id.startsWith(args[1]));
  if (found.length !== 1 || !found[0].sender) { console.error(found.length === 1 ? 'That report does not say which browser sent it.' : `"${args[1] ?? ''}" matches ${found.length} reports.`); process.exit(1); }
  writeFileSync(mineFile, JSON.stringify([...mine.add(found[0].sender)]) + '\n');
  console.log('Reports from that browser are now shown as yours.');
  process.exit(0);
}

if (args[0] === '--from') {
  if (!args[1]) { console.error('Name the SSH host to copy from.'); process.exit(1); }
  // The login prints the inbox whatever it is asked to run. A line that is not a report is skipped.
  const ssh = spawnSync('ssh', ['-T', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', '--', args[1]], { encoding: 'utf8', input: '', timeout: 60_000, maxBuffer: 2 ** 24 });
  if (ssh.status !== 0) { console.error(`Could not read the feedback from ${args[1]}: ${ssh.error?.message ?? ssh.stderr.trim()}`); process.exit(1); }
  const fetched = ssh.stdout.split('\n').flatMap(line => { try { return [JSON.parse(line)]; } catch { return []; } });
  // The host keeps its inbox, so reports already here, open or done, are skipped.
  const known = new Set([...reports, ...read(done)].map(r => r.id));
  const fresh = fetched.filter(r => typeof r?.id === 'string' && Array.isArray(r.moves) && !known.has(r.id));
  mkdirSync(dir, { recursive: true });
  appendFileSync(inbox, fresh.map(r => JSON.stringify(r) + '\n').join(''));
  reports.push(...fresh);
  console.log(`${fresh.length} new report${fresh.length === 1 ? '' : 's'} copied (${fetched.length} on the host).`);
}

if (!reports.length) { console.log('No open feedback reports.'); process.exit(0); }
const indent = text => text.split('\n').map(line => `    ${line}`).join('\n');
const numbered = moves => moves.map((m, i) => i % 2 ? m : `${i / 2 + 1}.${m}`).join(' ') || '(start)';
try {
  for (const r of reports) {
    const rating = r.rating === 'somewhat' ? 'SOMEWHAT HELPFUL (understood, could teach more)' : 'NOT HELPFUL';
    console.log(`\n=== ${r.id.slice(0, 8)}  ${rating}  ${r.at}  ${r.mode ?? 'unknown'}${r.level ? ` level ${r.level}` : ''}${r.automatic ? ' (automatic)' : ''}  ${senderName(r)}`);
    console.log(`  Moves: ${numbered(r.moves)}`);
    console.log(`  FEN:   ${r.fen}`);
    if (r.comment) console.log(`  Comment: ${r.comment}`);
    console.log(`  Reported (${r.title}):\n${indent([r.explanation, r.question].filter(Boolean).join('\n'))}`);
    if (!['hint', 'turn'].includes(r.mode)) { console.log('  (Written by the model or not replayable for free: not rerun.)'); continue; }
    try {
      const now = await lessonFor({ mode: r.mode, moves: r.moves, level: r.level ?? 1, strategy: r.strategy, taught: r.taught }, undefined, { allLevels: true });
      const text = r.mode === 'hint' ? now.levels.slice(0, r.level ?? 1).join('\n\n') : now.lesson.explanation;
      console.log(text.trim() === r.explanation.trim() ? '  Now: unchanged.' : `  Now (${now.lesson.title}):\n${indent(text)}`);
      if (r.mode === 'hint' && now.levels.length > (r.level ?? 1)) console.log(`  Later levels now:\n${indent(now.levels.slice(r.level ?? 1).join('\n\n'))}`);
    } catch (error) { console.log(`  Replay failed: ${error.message}`); }
  }
} finally { stopEngine(); stopClassical(); }
