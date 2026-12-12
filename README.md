# AI Chess Tutor

A locally runnable chess tutor using Node.js, chess.js and Stockfish, with optional features that use a server-side model provider. This repository shares source code for people to inspect and fork; it does not publish a running service or include the author's credentials and game records.

## Run your own copy

Requires Node.js 22 or newer.

```sh
npm ci
cp .env.example .env
./scripts/install-classical-eval.sh   # optional: builds Stockfish 15.1 into .engines/ (needs make and a C++ compiler)
./scripts/install-maia.sh             # optional: human-like opponent (Python venv with CPU PyTorch, about 1 GB, in .engines/)
npm run check
npm start
```

Stockfish 15.1 is the last release with the classical evaluation, which splits a score into named terms (pawn structure, mobility, king safety, space and so on). The tutor uses those terms to decide which positional idea to name in quiet positions (an outpost, a weak pawn, a pawn break, a trade of Black's best piece). Without it, the same ideas are named in a fixed order of preference. When the game ends, the tutor reviews every move with the engine and lists the costliest ones and what to practise.

Each game comes with a strategy (lib/strategy.mjs): a White set-up such as the London System or the King’s Indian Attack, picked at random and kept for three games. The tutor opens each game with the plan’s first move and the reason for it. In quiet positions the turn comment and Show the move suggest the plan’s next move when Stockfish rates it within 0.4 of a pawn of its best move; tactics come first. Each step's reason is checked against the board (`reasons` in lib/strategy.mjs), a skipped step is explained from Stockfish's line after it, and the plan is dropped, with one note, when the queens come off or its base pawn is gone (`planOff`). The game review says how far the plan got.

After the opening, lib/middlegame.mjs recognises the kind of middlegame on the board (an isolated pawn, a lead in development, a pawn on e5 …) and teaches its idea once, from standard middlegame theory with a model game. A lesson needs its picture on the board now and a move ago, a quiet moment, and an engine line within half a pawn of the best that carries the plan out; at most three per game. The browser keeps what was taught (`taught`, entries such as `outpost@24`) and sends it with each request, so the server stays stateless; later comments then link moves to the lesson, and the review lists the moves that used it. To add a lesson, add an entry to `lessons` with `when`, `teach`, `links` and `serves`, and a position or model game to test/middlegame.test.mjs.

With Maia-3 installed, Black can be a human-like opponent: choose a rating (1100 to 1900) under "Practice opponent". Maia predicts the moves players of that rating make, so Black's mistakes are the kind you meet in real games. Reduced-strength Stockfish stays available, and is used automatically if Maia is not installed or fails.

Your rating is in the ☰ menu. Each opponent shows its rating; weakened Stockfish was measured at about 1100 in 30 games against Maia 1100, 1500 and 1900. A game counts when it ends without takebacks against one opponent, and your rating moves Elo-style, starting at 1500. The scale is roughly Lichess's, not FIDE's. The record is kept in the player's browser, and the server keeps no ratings, so each visitor has their own. The same menu lists the piece values, which the tutor also uses when it counts trades.

Open http://127.0.0.1:3000. The coaching you see is built from Stockfish and chess.js, so no API key is needed. The features that call a model (Ask about this position, Review my move and Assess opponent's move) are switched off in the interface; CLAUDE.md, "Parked features", says how to bring one back. To use them, supply your own OPENAI_API_KEY_CHESS_TUTOR in .env. Compatible provider settings are documented in .env.example. LLM_MODEL writes the lessons; the optional LLM_AUDIT_MODEL fact-checks them before they are shown and defaults to LLM_MODEL. For OpenAI reasoning models (GPT-5 and later), LLM_REASONING_EFFORT sets how much the writer thinks; the fact-check uses the same value when it uses the same model. Set LLM_AUDIT_BASE_URL to run the fact-check on a separate OpenAI-compatible server, such as a local Ollama, while lessons use OpenAI. Turn commentary after each move is built from Stockfish and chess.js without a model call; set TUTOR_TURN_COMMENTARY=model for the earlier model-written version. Hints are built the same way: every comment after Black’s move ends with the questions that show where to look, the answer and the rule behind it; press Show the move for the move, Black’s best reply and a tempting move that fails; set TUTOR_HINTS=model for the earlier model-written hints. Model requests use your configured provider and account. The server writes game events and questions to game-history.txt; this file stays local.

## Public and private files

Share package.json, package-lock.json, server.mjs, lib/, public/, the required skills/chess-tutoring/SKILL.md, .env.example, .gitignore, this README, .github/workflows/check.yml and deploy/. The teaching guide is loaded by the application at startup; omitting it without changing the app breaks startup.

Keep .env files, credentials, node_modules, game-history.txt, chess-tutor-research.md, logs, and machine-specific tooling private. .gitignore excludes these files. Ignore rules do not remove files already committed: inspect the staged diff before every commit and inspect existing history before first publication.

## Development process

Use one canonical GitHub repository and a local working copy. Do not maintain independently edited public and private versions of the application. Keep personal settings in ignored configuration and reusable behavior in source code.

1. Before starting work, pull the latest main with git pull --ff-only from a clean working tree.
2. Create a feature branch for one change. Keep secrets and local records out of commits.
3. Run npm run check, which checks JavaScript syntax, and npm test. CI runs both on every push and pull request. Tests that need the locally built engines in .engines/ are skipped where those are missing, as on CI.
4. Run npm start and manually check starting a game, a legal move and Black reply, hints, undo, and history saving. Tutor checks require your own model credentials.
5. Review git diff and the staged file list. Push the feature branch and open a pull request when ready to share it.
6. Merge after review and passing CI, then update the local main before starting the next change.

These are contributor instructions, not authorization for an assistant to commit, push, switch branches, or publish without the owner's approval.

Before the first publication, inspect the destination repository and compare any existing Spark/exported code. Preserve existing history; do not force push or overwrite an existing app. Keep runtime configuration and history on the host.

## Deploying

A host serves the app from its own checkout of this repository, separate from any checkout used for editing. deploy/deploy.sh, run every five minutes by the systemd user timer in deploy/, fetches main over HTTPS and fast-forwards that checkout to the newest commit once its GitHub checks have passed. It reinstalls dependencies when package.json or package-lock.json changed, restarts the service and checks that it answers; if not, it goes back to the previous commit. It needs no GitHub credentials, and nothing on GitHub can reach the host. So pushing to main deploys, after CI passes. The comments in deploy/ explain installing the units and the settings.

Give the serving checkout its own .env, .engines/ and records, or links to the editing checkout's copies; A copied .engines/ runs only on the same CPU architecture and Python version, and the Maia virtual environment's scripts name the path it was built in: on another host, run the install scripts again or rewrite that path in .engines/maia-venv/bin.

For monitoring, `/api/status` reports `"disk":"ok"`, or `"low"` when under 10% of the disk is free; an uptime monitor can alert when that text is missing. To judge whether the host is big enough, run `npm run usage -- https://your-tailnet-name:8443` from any machine on the tailnet (or `npm run usage` on the host, with its PORT): it shows games per day and how long searches waited for a free engine at the busiest hour, from `/api/usage`, which answers only off Cloudflare. To review feedback sent to the hosted app without an admin login there, deploy/feedback-ssh.sh adds an SSH login on the tailnet, for one key, that can only print the feedback inbox; `npm run feedback -- --from <ssh host>` then copies the new reports and replays them through the code in your checkout. Each report carries a random number for the browser it came from, so the list shows which reports share a sender; `npm run feedback -- --mine <report id>` marks that browser as yours. The game log and feedback inbox do not need watching: they are rolling windows, trimmed by age (`CHESS_RETENTION_DAYS`) and size.

Treat any hosted app as a separate runtime, not a second source of truth. Do not retire a working local copy until all unique changes are preserved and the replacement editing environment has been verified. Publishing this repository does not deploy an app.

## Licensing

Project source, tutor prompts, and the teaching guide are licensed under the [MIT License](LICENSE). Third-party dependencies retain their own licenses: chess.js is BSD-2-Clause and Stockfish is GPL-3.0, as recorded in package-lock.json. The optional Stockfish 15.1 build (GPL-3.0) is downloaded and compiled locally by the install script, runs as a separate process, and is not part of this repository. The same holds for the optional Maia-3 install (AGPL-3.0, with PyTorch), which lives in a private virtual environment under .engines/. The project MIT license does not relicense those dependencies.
