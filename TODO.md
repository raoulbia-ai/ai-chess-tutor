# To do

## Middlegame coaching after the first lesson (noted 2026-12-16)

**Problem.** Middlegame advice stops soon after it starts. `lib/middlegame.mjs` gives at most 3 lessons a game, at least 8 half-moves apart, each taught once. After that it only adds a one-line "That move fits your middlegame idea…", once for each way a move can fit. So while a lesson's position is still on the board, the player mostly hears nothing more about it.

**Ideas, in order of value for the effort:**

1. **Plan tracker.** While a lesson's position holds, add one line to each turn comment saying where the plan stands. For example: "Your minority attack: b4 is in, next is b5 to make Black's c6 pawn weak." Each lesson's `serves()` and `links` already define the steps.
2. **"The position changed" note.** When a lesson's position goes away (its `when()` stops holding), say so once, and say what the position is about now. Most middlegame mistakes come from playing the old plan after the position has changed.
3. **Black's plan in the same position.** Many lessons come in pairs (your isolated pawn / their isolated pawn). Say what Black is aiming for.
4. **A balance check every few moves:** material, king safety, pawn structure and active pieces, with who is better and why. This is the largest of the four and the most likely to sound the same every time.

**Risks (plan and test carefully):**

- **Noise:** the turn comment already has a main point, "Before you move" and sometimes a lesson. Keep it to at most one middlegame line per turn.
- **Flip-flopping:** the main idea must only change when its position goes away, never just because another idea scores a little higher on one move.
- **Disagreeing with the engine:** keep the `engineAgrees` check, and never point at a plan step the engine rejects.
- **Disagreeing with the rest of the comment:** if there is a tactic, it comes first and the plan line is left out (see `quiet` in `lib/lesson.mjs`).

**Testing:**

- Replay the model games in `test/middlegame.test.mjs` and a dozen real games from the feedback inbox.
- Read the full comment for every move, not just the new line.
- Add regression tests for flip-flopping and for a plan line showing next to a tactic.

Pure chess.js and the engine, with no model call (see CLAUDE.md, parked features). Teaching must come from established middlegame theory and checked model games, as the existing lessons do.
