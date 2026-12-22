# Krikbuzz Live

[Open the match centre](https://krikbuzz-live-26md.onrender.com) · [Architecture](ARCHITECTURE.md)

The preview runs on a free Singapore instance. It can sleep when idle and lose local state on redeploy or restart.

A simulated India–Australia T20 that runs continuously while the server is online. Follow deliveries, call the next over, ask for a stat, and see what changed after a network drop. The teams and results are fictional.

## Run locally

Use Node 24 and npm. The browser and API share an origin. No separate frontend build is needed.

```sh
npm ci
cp .env.example .env
npm start
```

Open http://localhost:3000 in two windows. Check http://localhost:3000/api/health for the exact health response. A fresh database starts with 48 generated deliveries and continues every 2.6 seconds. Each game contains up to two 20-over innings. The game number increments after the chase. The stream is always called `demo`.

### Test logins

- **Fan** — Sign in → Try as a demo fan. This creates an isolated fan with a random password, so judges never collide on a shared prediction. For a reusable login, choose Create account with your own email-shaped identifier and a password of 8–128 characters. No verification email is sent.
- **Admin** — Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` privately before first startup to provision an operator, then use the same login endpoint. An existing user is never promoted by matching an email. Changing the environment later does not reset a stored password. The operator can open the account dialog and choose **Simulate next ball**. The server checks the role on every request. No public admin password is shipped.

### Configuration

See [the environment template](.env.example). Keep the real file out of Git.

| Variable | Purpose |
| --- | --- |
| PORT, HOST, DB_PATH | Defaults to 3000, all interfaces and ./data/krikbuzz.sqlite. The image uses /data/krikbuzz.sqlite. |
| GEMINI_API_KEY | Preferred option. Use a dedicated free-tier project in [Google AI Studio](https://aistudio.google.com/apikey). This selects gemini-3.1-flash-lite through Google’s OpenAI compatibility endpoint and overrides the generic settings. |
| AI_BASE_URL, AI_MODEL, AI_API_KEY | An OpenAI-compatible chat completions endpoint ending in /v1, a model that accepts temperature and max_tokens, and its private key. Use a provider budget cap. The commentary pool refreshes on demand after one hour per outcome. Each feature has its own 60-second cooldown after a 429. The upstream provider can still enforce a shared quota. |
| REDIS_URL, HUB_ONLY | Optional shared Redis channel for two processes on the same machine. Only the primary runs the timer. |
| VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT | Optional overrides for the Web Push key pair and contact URI. By default the server creates a key pair in the local database on first boot. Use HTTPS. |

### Feature status

| Area | Implementation and verification |
| --- | --- |
| Auth | Salted scrypt, hashed expiring bearer sessions and server roles. Contract tests check forged roles and logout. |
| Scoring | Wides, no-balls, free hits, wickets, rotating strike, chase, legal overs and run rates. Unit tests cover boundaries and resets. |
| Realtime | SQLite history plus cursor replay before live events. A local two-process Redis test delivered 300/300 messages to 50 clients. Run the public test separately. |
| Predictions | One-based next over, one pick per fan, instant lock on the first delivery including extras. The active pick stays visible as runs accumulate. The leaderboard shows 10, 3 or 0 point awards and exact hits across games. |
| Chat | Live messages and five attempts per sliding ten seconds. A local blocklist runs first. With a key, a model checks remaining messages and outages return 503. |
| AI | Constrained commentary, question routing and three innings highlights. Mock-provider tests cover response validation. Without a key, deterministic commentary, known questions, local blocklist and statistical highlights remain available. That mode does not provide live model inference. |
| Bonuses | Offline scorecard and reconnect tested in Chrome. Voice requires browser speech recognition and microphone consent. Wicket notifications use in-tab alerts by default. Sign in before enabling alerts for background push. If the database resets on a free host, switch alerts off and on again. Real-device voice and remote push require separate checks. |

## Try the match centre

1. Follow the asterisk for the striker. The crease strip includes a new batter before their first delivery. Compare the figures in Scorecard with the current partnership and chase equation.
2. Filter Commentary to wickets or boundaries. In Overs, each bar shows the over total and a red dot marks an over with a wicket. Open the latest completed innings for three highlights.
3. Lock a pick and watch the next over start. Even a wide locks the pick. The card shows the active pick until settlement while accepting a prediction for the following over.
4. Ask “Who is bowling right now?”, “How many runs in over 5?” or “How many runs did Kohli score?” The answer includes its source sequence. At an over change, only the previous bowler is known. Unknown players, unrecorded overs and predictions about the winner receive a refusal.
5. After a successful visit, go offline and reload. Inspect the cached scorecard and saved sequence, then reconnect. The app retries automatically and also offers a Retry button.

## Verification

```sh
npm test
npm run ui
npm run load -- http://127.0.0.1:3000
```

The first command runs isolated tests. The second launches a fresh local Chrome profile. It checks horizontal overflow, console and runtime errors, tab navigation, filters, sign-up, prediction settlement, Q&A, chat, innings highlights, offline recovery and the admin simulator. It uses fixed local deliveries at 320, 390, 840 and 1440 pixels. Tests keep deployment credentials out of the local runs. The third needs a running service. Replace the URL with the public origin for a deployment test. It follows six deliveries per connection, checks consecutive sequence numbers and compares a separate reconnect to HTTP history. The script samples the server clock via the health response header before and after the run. It reports conservative latency bounds and the spread between the first and last fan. Large clock steps invalidate the run.

For two hubs, start an isolated local Redis server, then run `REDIS_URL=redis://127.0.0.1:6379 sh scripts/cluster.sh`. Both processes must share a local SQLite file. Do not point this test at a production Redis channel.

## Deployment

The Dockerfile starts one Node process. Mount persistent, writable storage at `/data`, use an always-on instance, route HTTPS and WebSocket upgrades to the same port, and set the health path to `/api/health`. Check write permissions for the container's node user. A sleeping service or ephemeral disk is suitable only for previews. Size storage for more than 33,000 new rows a day plus chat, indexes and WAL. Back up the database and check free space. Keep one simulator running per database.

Open a clean browser window, verify a new ball within three seconds, and sign up with a fresh account. Set a model key on the host, confirm live events later acquire `ai:true` in stored history, test abuse rejection and verify a refusal. Check a restart preserves the sequence. See [ARCHITECTURE.md](ARCHITECTURE.md) for replay, contracts and trade-offs.

## Measured replay and delivery

**21 December 2026 · Singapore preview · 50 clients on one test machine.** After calibrating clocks, all 300 expected events arrived in order. A separate client replayed both missed deliveries. The conservative 95th-percentile latency bound was 329 ms. The maximum upper bound was 435 ms and the largest spread between the first and last fan on the same ball was 143 ms. Clock offset was bounded between +52 and +150 ms. The run covers an awake service under these conditions. Earlier uncalibrated measurements are superseded.

A two-process Redis run on localhost delivered 300/300 messages with an 11 ms maximum upper bound. A fresh Chrome profile reloaded the public scorecard offline and reconnected. The live service returned a Gemini-generated line, refused a weather question, rejected a fan simulation with 403 and blocked an abusive chat message with 422.

**22 December 2026 · Local upgrade.** All 18 Node tests and the Chrome suite passed. Two local hubs with Redis delivered 300 of 300 messages to 50 clients. The reconnecting client recovered both missed balls. The measured upper bounds were 6 ms at the 95th percentile and 9 ms maximum, with a 7 ms maximum spread. These measurements apply only to localhost. The provider tests used mock responses.

## AI usage log

On 21 December 2026, OpenAI Codex assisted with the scoring engine, persistence, WebSocket replay, API, frontend, AI adapter, tests, deployment configuration and documentation. OpenAI image generation produced the fictional batter artwork. The match data is simulated locally. The optional runtime model receives delivery fields, computed facts and questions or chat text. Tokens, login details and account identifiers are excluded from model prompts. Never include personal information in public chat.

Inter, Space Grotesk and Lucide licenses are in [licenses](licenses).

On 22 December 2026, Codex assisted with shared match statistics, deterministic question handling, validated commentary rotation, per-feature cooldowns, UI and accessibility changes, and regression tests.

The final round of Codex assistance added match questions, seed commentary recovery, reconnect recaps, contextual prompts, and concurrent prediction and replay tests.

## Quick demo

1. Open the match in two windows. Use a demo fan to call the next over.
2. Disconnect one window while deliveries continue. Reconnect to see the missed runs, wickets and any prediction points. Choose **View missed deliveries** to jump back.
3. Ask “Who got out last?”, “How many runs in the last three completed overs?” and “Who will win?”. The first two use recorded events. The third refuses to forecast a winner.
4. Check the network response for “Could you give me the score please?”. The `X-Answer-Source: model-routed` header confirms a validated model selection. Exact questions intentionally bypass Gemini. The state flag `ai` means a key is configured. Individual ball and summary flags indicate validated AI output.
