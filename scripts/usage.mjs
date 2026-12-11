// Usage report: games per day, the busiest hour, and how long searches waited for a free engine, which is the number
// that says whether the VM is big enough. Reads the server's /api/usage, which answers only on the tailnet or the
// host itself (server.mjs).
//   npm run usage                                   the app on this machine (PORT, default 3000)
//   npm run usage -- https://your-tailnet-name:8443  the hosted app, from any machine on the tailnet
const base = process.argv[2] || process.env.CHESS_USAGE_URL || `http://127.0.0.1:${process.env.PORT || 3000}`;
// A busy hour whose slowest 5% of searches wait longer than this means players are noticing.
const slowMs = 2000, minSearches = 20;

let data;
try {
  const response = await fetch(new URL('/api/usage', base), { signal: AbortSignal.timeout(15000) });
  data = await response.json();
  if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
} catch (error) {
  console.error(`Could not read ${new URL('/api/usage', base)}: ${error.message}`);
  process.exit(1);
}

const seconds = ms => `${(ms / 1000).toFixed(1)} s`;
console.log(`Engines: ${data.engines} · searching now: ${data.running} · queued now: ${data.queued} · disk: ${data.disk}\n`);

// Per day: games from the game log, and the engine figures of that day's worst hour (by the slowest 5% of waits).
const days = new Map(data.games.map(entry => [entry.day, { ...entry }]));
for (const hour of data.hours) {
  const day = hour.hour.slice(0, 10);
  if (!days.has(day)) days.set(day, { day, games: 0, busiestHourGames: 0 });
  const entry = days.get(day);
  entry.searches = (entry.searches ?? 0) + hour.searches;
  if (hour.searches >= minSearches && (!entry.worst || hour.p95WaitMs > entry.worst.p95WaitMs)) entry.worst = hour;
}
const rows = [...days.values()].sort((a, b) => a.day.localeCompare(b.day)).slice(-14);
if (!rows.length) console.log('No games or engine searches recorded yet.');
else {
  console.log('Day          Games  Busiest hour  Searches  Worst hour: 95% of searches waited under  Longest wait  Longest queue');
  for (const row of rows) {
    const worst = row.worst;
    console.log([row.day, String(row.games).padStart(5), String(row.busiestHourGames).padStart(12), String(row.searches ?? 0).padStart(9),
      (worst ? `${seconds(worst.p95WaitMs)} (${worst.hour.slice(11, 16)} UTC)` : '–').padStart(40),
      (worst ? seconds(worst.maxWaitMs) : '–').padStart(13), (worst ? String(worst.maxQueued) : '–').padStart(14)].join('  '));
  }
}

const recent = rows.slice(-7).filter(row => row.worst);
const slow = recent.filter(row => row.worst.p95WaitMs > slowMs);
console.log('');
const days_ = n => `${n} active day${n === 1 ? '' : 's'}`;
if (!recent.length) console.log('Verdict: not enough engine activity in the last 7 days to judge.');
else if (slow.length) console.log(`Verdict: on ${slow.length} of the last ${days_(recent.length)}, players waited more than ${seconds(slowMs)} for an engine at the busiest hour. Consider a bigger VM (more cores = more engines).`);
else console.log(`Verdict: no real waiting in the last ${days_(recent.length)}. The VM is big enough.`);
