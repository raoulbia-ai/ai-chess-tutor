# Notes for AI agents working on this repo

See README.md for setup, commands and the release checklist. Run `npm run check` and `npm test` before committing.

The running app is served from a separate checkout that deploy/deploy.sh fast-forwards to main once CI passes (README, "Deploying"). Pushing to main is therefore a deploy, and restarting the service does not pick up edits made here. Never edit, commit in, or reset the serving checkout.

## Parked features

These features were removed from the UI on 2026-12-10 to keep the tutor card simple. Their code is intact and still works, so they can be brought back by flipping a flag. Do not delete this code as "dead" without asking the user.

| Feature | Button (public/index.html) | Flag (public/app.js) | Server mode |
|---|---|---|---|
| Review my move: replays the learner's last move and a likely reply, then the engine's preferred move from the same position | `#review` | `features.reviewMove` | `review` |
| Assess opponent's move: explains Black's last move, what White should check now, and a plan for the next few moves | `#assess` | `features.assessOpponent` | `assess` |

How it is parked:

- `public/index.html`: both buttons are still in `.tutor-actions`, with the `hidden` attribute.
- `public/app.js`: `const features = { reviewMove: false, assessOpponent: false }` near the top. `renderControls()` sets each button's `hidden` from its flag. The click handlers (`tutor('review')`, `tutor('assess')`) and the enable/disable rules are unchanged.
- Server side is untouched and still accepts both modes: `lib/lesson.mjs` (`tutorModes`, the `review` demonstration and the `assess` opponent move), and `lib/tutor.mjs` (`opponentAssessment()`, the assessment prompt rule, audit and fallback text).
- `skills/chess-tutoring/SKILL.md` still has the "Assess the opponent's move" and "Review or demonstration" guidance. It is part of every tutor prompt, so leave it unless you are removing the features for good.

To bring one back: set its flag to `true` in `public/app.js`. Then:

- Make room in `.tutor-actions` (a two-column grid). Its slots now hold "Show the move" and "↶ Try my last move again" (`#undo`). `#assess` spans both columns (`style.css`).
- Mention it again in the "Your tutor is back." message in `$('independent').onchange`, and put back "Hints and reviews are off" in the unassisted-practice message.

To remove one for good: delete the button, its flag and handler, its mode in `lib/lesson.mjs`, its branch in `lib/tutor.mjs`, its SKILL.md guidance, and this entry.
