# Notes for AI agents working on this repo

See README.md for setup, commands and the release checklist. Run `npm run check` and `npm test` before committing.

The running app is served from a separate checkout that deploy/deploy.sh fast-forwards to main once CI passes (README, "Deploying"). Pushing to main is therefore a deploy, and restarting the service does not pick up edits made here. Never edit, commit in, or reset the serving checkout.

## Parked features

These features were removed from the UI on 2026-12-10 to keep the tutor card simple and the app free of model calls. Their code is intact and still works, so they can be brought back by flipping a flag. Do not delete this code as "dead" without asking the user.

| Feature | Element (public/index.html) | Flag (public/app.js) | Server mode |
|---|---|---|---|
| Review my move: replays the learner's last move and a likely reply, then the engine's preferred move from the same position | `#review` | `features.reviewMove` | `review` |
| Assess opponent's move: explains Black's last move, what White should check now, and a plan for the next few moves | `#assess` | `features.assessOpponent` | `assess` |
| Ask about this position: answers a typed question about the current position, fact-checked against the board (see the Ask notes below) | `#ask-form` | `features.askQuestion` | `question` |

These three are the only features that call the model. With all three off, the app needs no API key: the status line in `public/app.js` shows "● Tutor ready" whatever `/api/status` reports for `configured`, through `usesModel`.

How it is parked:

- `public/index.html`: `#review` and `#assess` are still in `.tutor-actions`, and `#ask-form` is below them. All three have the `hidden` attribute.
- `public/app.js`: `const features = { reviewMove: false, assessOpponent: false, askQuestion: false }` near the top. `renderControls()` sets each element's `hidden` from its flag. The handlers (`tutor('review')`, `tutor('assess')`, `$('ask-form').onsubmit` → `tutor('question', …)`) and the enable/disable rules are unchanged.
- The server refuses every tutor request that would call the model unless `TUTOR_MODEL_FEATURES=on` (`needsModel()` in `lib/lesson.mjs`, checked in `server.mjs`), so a key left in `.env` cannot be spent by visitors of the public instance. The code behind them is untouched: `lib/lesson.mjs` (`tutorModes`, the `review` demonstration and the `assess` opponent move), and `lib/tutor.mjs` (`narrate()`, `opponentAssessment()`, the question and assessment prompt rules, the fact-check, rewrite and fallback text, and the legality and coverage answers for questions).
- `skills/chess-tutoring/SKILL.md` still has the "Assess the opponent's move" and "Review or demonstration" guidance. It is part of every model prompt, so leave it unless you are removing the features for good.

To bring one back: set its flag to `true` in `public/app.js`, and make sure the server has a key and `TUTOR_MODEL_FEATURES=on` in `.env`. The public instance would then spend that key for anyone, so add a per-visitor limit or a sign-in first. Then:

- For Review or Assess, make room in `.tutor-actions` (a two-column grid). Its slots now hold "Show the move" and "↶ Try my last move again" (`#undo`). `#assess` spans both columns (`style.css`). Mention it again in the "Your tutor is back." message in `$('independent').onchange`, and put back "Hints and reviews are off" in the unassisted-practice message.
- For Ask, nothing else needs to move: the form sits below `.tutor-actions` on its own.

Ask notes, from a review on 2026-12-10, in case it comes back:
- Each question is sent alone. The model doesn't see the turn comment, the hint or earlier questions, so follow-ups such as "if I do as suggested" rely on guessing.
- Moves the question names are checked for legality and coverage but not evaluated by the engine, unless they are among Stockfish's top three lines.
- Judgements such as "White is better" are approved only by the auditor model.
- Fixes to try first: send the last tutor message and the previous question and answer with each question, and analyse any move the question names (the way `data.candidate` works for other modes).

To remove one for good: delete its element, flag and handler, its mode in `lib/lesson.mjs`, its branch in `lib/tutor.mjs`, its SKILL.md guidance, and this entry.

### Read aloud (parked 2026-12-16)

The "Read aloud" row (checkbox, ↻ Replay, Pause voice, speed) is hidden behind `features.readAloud` in `public/app.js`. It uses the browser's speech synthesis only, with no server or model call, so it needs no key. `renderControls()` hides `#voice-controls` and also `#replay`, because `positionTutorComment()` moves `#replay` into the board comment on narrow screens. `speak()`, `cancelSpeech()` and the handlers are unchanged. With the row hidden, `#voice` stays unchecked, so nothing is spoken. To bring it back, set the flag to `true`. If Review comes back without it, its demonstration loses the Replay button but keeps Play sequence.

## Public instance

Since 2026-12-11 the app is also public at https://chess.genaisolutions.net, through a Cloudflare Tunnel on the serving host. So: ratings live in each player's browser (`lib/rating.mjs`), searches run on a pool of Stockfish processes so players do not queue behind each other (`lib/engine.mjs`, `CHESS_ENGINES`), the server limits requests per visitor (`limits` in `server.mjs`, keyed by `CF-Connecting-IP`), keeps the game log and feedback inbox as rolling windows by age and size (`lib/records.mjs`, `CHESS_RETENTION_DAYS`), reports `disk: "ok"` or `"low"` in `/api/status` for an uptime monitor, and serves a usage report (`npm run usage`, `/api/usage`, tailnet only: refused when `CF-Connecting-IP` is present), stores a random per-browser number with each feedback report (`senderId` in `public/app.js`) so the owner’s reports can be told from other players’, and `public/privacy.html` describes what is kept. Keep that page true when you change what the app stores or sends.
