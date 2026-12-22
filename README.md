<div align="center">
  <a href="https://krikbuzz-live-26md.onrender.com/">
    <img src="public/mark.svg" alt="Krikbuzz Live" width="68" height="68" />
  </a>

  <h1>Krikbuzz Live</h1>

  <p>
    <strong>Real-time India–Australia T20 match centre</strong><br />
    Sub-second WebSocket scorecards · Ordered reconnect replay · Over predictions · Grounded Gemini AI
  </p>

  <p>
    <a href="https://krikbuzz-live-26md.onrender.com/"><img src="https://img.shields.io/badge/LIVE_DEMO-Open_Match_Centre-6366f1?style=for-the-badge&logo=render&logoColor=white" alt="Open Live Match Centre" /></a>
    <a href="ARCHITECTURE.md"><img src="https://img.shields.io/badge/ARCHITECTURE-System_Design-1e293b?style=for-the-badge&logo=readthedocs&logoColor=94a3b8" alt="Architecture" /></a>
  </p>

  <p>
    <img src="https://img.shields.io/badge/Node.js-24+-1e293b?style=flat-square&logo=nodedotjs&logoColor=34d399" alt="Node.js 24+" />
    <img src="https://img.shields.io/badge/SQLite-WAL-1e293b?style=flat-square&logo=sqlite&logoColor=38bdf8" alt="SQLite WAL" />
    <img src="https://img.shields.io/badge/WebSockets-ws_%2B_Redis-1e293b?style=flat-square&logo=socketdotio&logoColor=f8fafc" alt="WebSockets + Redis" />
    <img src="https://img.shields.io/badge/Gemini-3.1_Flash--Lite-1e293b?style=flat-square&logo=googlegemini&logoColor=818cf8" alt="Gemini 3.1 Flash-Lite" />
  </p>
</div>

> **Live App:** [https://krikbuzz-live-26md.onrender.com/](https://krikbuzz-live-26md.onrender.com/) · **Architecture:** [ARCHITECTURE.md](ARCHITECTURE.md)
>
> The preview runs on a free Singapore instance. It can sleep when idle and lose local state on redeploy or restart.

A simulated India–Australia T20 that runs continuously while the server is online. Follow deliveries, call the next over, ask for a stat, and see what changed after a network drop. The teams and results are fictional.

---

## Preview

<p align="center">
  <a href="https://krikbuzz-live-26md.onrender.com/">
    <img src="assets/screenshots/preview-showcase.png" alt="Krikbuzz Live desktop dashboard and mobile-first match centre" width="100%" />
  </a>
  <br />
  <sub><em>Desktop broadcast dashboard &amp; mobile-first view — live scoreboard, AI commentary, over predictions, grounded Ask Q&amp;A, and leaderboard.</em></sub>
</p>

**Stack:** Node.js 24 native HTTP & `node:sqlite` (WAL) · `ws` + optional `ioredis` · `web-push` · Gemini 3.1 Flash-Lite (OpenAI-compatible) · Vanilla ES Modules & PWA Service Worker (no frontend build step). See [ARCHITECTURE.md](ARCHITECTURE.md) for the architecture diagram, data model, replay protocol, and 100k-fan scaling trade-offs.

---

## Feature Status & Requirements

| Area | Req | Implementation & Verification |
| --- | --- | --- |
| **Auth & Roles** | M1 | Salted `scrypt`, hashed expiring Bearer sessions, and server-enforced `fan`/`admin` roles. Contract tests check forged roles, `403` fan simulation, and logout. |
| **Live Feed & Scoring** | M2 | Monotonic `seq` per delivery; wides, no-balls, free hits, wickets, strike rotation, chase targets, legal overs, and CRR/RRR. Unit tests cover boundaries and resets. |
| **Realtime & Replay** | M3, G1 | SQLite history plus ordered cursor replay before live events (`<1s` fan-out). Reconnecting clients get a missed-delivery recap. Optional local 2-process Redis hub delivered `300/300` to 50 clients; live preview runs a single process. |
| **Predictions & Leaderboard** | M4 | One-based next over (`0-5`, `6-10`, `11+`), one pick per fan, atomic lock on the first delivery including extras. Active pick stays visible until settlement (`10`/`3`/`0` pts) with exact-hit standings across games. |
| **Fan Chat** | M5 | Realtime chat with 5 attempts per sliding 10 seconds (`429`). Local blocklist runs first; with a key, Gemini checks remaining messages (`422` on abuse, `503` fail-closed on outage). |
| **AI Commentary, Ask & Highlights** | M6, G2 | Non-blocking batched commentary from ball data only; grounded "Ask the match" computed from stored balls with refusals (`X-Answer-Source: model-routed` on model-selected paraphrases); 3 validated highlights per completed innings. Without a key, deterministic commentary, known questions, local blocklist, and statistical highlights remain available without live inference. |
| **Product Quality & Bonuses** | M7, Bonus | Responsive mobile & desktop UI (`320`–`1440px`), loading/empty/error states, keyboard tabs, and live announcements. Offline PWA scorecard & reconnect verified in Chrome on live HTTPS (zero tokens/picks/chat cached). Voice Ask and background Wicket Push are implemented with in-tab/typed fallbacks; real-device mic and closed-tab remote push require physical device verification. |

<details>
<summary><strong>API &amp; WebSocket Contract</strong> (exact routes used by automated tests)</summary>

| Method / Proto | Route | Input / Query | Response / Notes |
| --- | --- | --- | --- |
| `GET` | `/api/health` | — | `{ "status": "ok" }` (`+ X-Server-Time`) |
| `POST` | `/api/auth/signup` | `{ email, password, name }` | `{ "token": "...", "user": {...} }` (`fan` role) |
| `POST` | `/api/auth/login` | `{ email, password }` | `{ "token": "...", "user": {...} }` (Bearer auth) |
| `GET` | `/api/matches` | — | `{ "matches": [{ "id": "demo", ... }] }` |
| `GET` | `/api/matches/:id/balls` | `?since=<seq>` | `{ "balls": [...] }` strictly after `seq` |
| `WS` | `/ws` | `?matchId=demo&since=<seq>` | Ordered `"type": "ball"` with increasing integer `"seq"`, then `"ready"`, then live |
| `POST` | `/api/matches/:id/predictions` | `{ innings, over, bucket }` | Bearer auth; `0-5`, `6-10`, `11+`; `409` on locked/duplicate |
| `GET` | `/api/matches/:id/leaderboard` | — | `{ "leaderboard": [...] }` |
| `POST` | `/api/matches/:id/chat` | `{ text }` | Bearer auth; `5/10s` (`429`); abuse blocked (`422`) |
| `POST` | `/api/matches/:id/ask` | `{ question }` | `{ "answer": "...", "seq": <n> }` |
| `POST` | `/api/matches/:id/simulate` | `{}` | Admin Bearer auth only (`401`/`403` otherwise) |

Supporting routes: `POST /api/auth/logout`, `GET /api/matches/demo/state`, `GET /api/matches/demo/chat`, `POST /api/matches/demo/push`.

</details>

---

## Run Locally

Use Node 24 and npm. The browser and API share an origin. No separate frontend build is needed.

```bash
npm ci
cp .env.example .env
npm start
```

Open http://localhost:3000 in two windows. Check http://localhost:3000/api/health for the exact health response. A fresh database starts with 48 generated deliveries and continues every 2.6 seconds. Each game contains up to two 20-over innings. The game number increments after the chase. The stream is always called `demo`.

### Test Logins

- **Fan** — Sign in → **Try as a demo fan**. This creates an isolated fan with a random password, so judges never collide on a shared prediction. For a reusable login, choose **Create account** with your own email-shaped identifier and a password of 8–128 characters. No verification email is sent.
- **Admin** — Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` privately before first startup to provision an operator, then use the same login endpoint. An existing user is never promoted by matching an email. Changing the environment later does not reset a stored password. The operator can open the account dialog and choose **Simulate next ball**. The server checks the role on every request. No public admin password is shipped.

### Configuration

See [`.env.example`](.env.example). Keep the real `.env` file out of Git.

| Variable | Purpose |
| --- | --- |
| `PORT`, `HOST`, `DB_PATH` | Defaults to `3000`, all interfaces, and `./data/krikbuzz.sqlite`. The Docker image uses `/data/krikbuzz.sqlite`. |
| `GEMINI_API_KEY` | Preferred option. Use a dedicated free-tier project in [Google AI Studio](https://aistudio.google.com/apikey). Selects `gemini-3.1-flash-lite` via Google’s OpenAI-compatible endpoint and overrides generic AI settings. |
| `AI_BASE_URL`, `AI_MODEL`, `AI_API_KEY` | An OpenAI-compatible chat completions endpoint ending in `/v1`, a model accepting `temperature` and `max_tokens`, and its private key. Use a provider budget cap. The commentary pool refreshes on demand after one hour per outcome. Each feature has its own 60-second cooldown after a 429. The upstream provider can still enforce a shared quota. |
| `REDIS_URL`, `HUB_ONLY` | Optional shared Redis channel for two processes on the same machine. Only the primary runs the timer. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Optional overrides for the Web Push key pair and contact URI. By default the server creates a key pair in the local database on first boot. Use HTTPS. |

---

## Try the Match Centre

1. Follow the asterisk for the striker. The crease strip includes a new batter before their first delivery. Compare the figures in **Scorecard** with the current partnership and chase equation.
2. Filter **Commentary** to wickets or boundaries. In **Overs**, each bar shows the over total and a red dot marks an over with a wicket. Open the latest completed innings for three highlights.
3. Lock a pick and watch the next over start. Even a wide locks the pick. The card shows the active pick until settlement while accepting a prediction for the following over.
4. Ask “Who is bowling right now?”, “How many runs in over 5?” or “How many runs did Kohli score?” The answer includes its source sequence. At an over change, only the previous bowler is known. Unknown players, unrecorded overs and predictions about the winner receive a refusal.
5. After a successful visit, go offline and reload. Inspect the cached scorecard and saved sequence, then reconnect. The app retries automatically and also offers a **Retry** button.

### Quick Demo

1. Open the match in two windows. Use a demo fan to call the next over.
2. Disconnect one window while deliveries continue. Reconnect to see the missed runs, wickets and any prediction points. Choose **View missed deliveries** to jump back.
3. Ask “Who got out last?”, “How many runs in the last three completed overs?” and “Who will win?”. The first two use recorded events. The third refuses to forecast a winner.
4. Check the network response for “Could you give me the score please?”. The `X-Answer-Source: model-routed` header confirms a validated model selection. Exact questions intentionally bypass Gemini. The state flag `ai` means a key is configured. Individual ball and summary flags indicate validated AI output.

---

## Verification & Benchmarks

```bash
npm test
npm run ui
npm run load -- http://127.0.0.1:3000
```

- **`npm test`** runs isolated unit, contract, persistence, concurrent prediction race, 1,024-ball replay, and mock-provider AI tests (keeping deployment credentials out of local runs).
- **`npm run ui`** launches a fresh Chrome profile and checks horizontal overflow, console/runtime errors, tab navigation, filters, sign-up, prediction settlement, Q&A, chat, innings highlights, offline recovery, and admin simulation across `320`, `390`, `821`, `840`, `1280`, and `1440` px.
- **`npm run load -- <origin>`** connects 50 clients for 6 deliveries each, checks consecutive sequence numbers, compares a separate reconnect against HTTP history, and reports clock-calibrated conservative latency bounds and fan-out spread.
- **Two-hub Redis demo:** start an isolated local Redis instance and run `REDIS_URL=redis://127.0.0.1:6379 sh scripts/cluster.sh` (both processes share one local SQLite file; do not point at production Redis).

| Run | Environment | Delivery & Replay | Latency Upper Bounds | Spread |
| --- | --- | --- | --- | --- |
| **21 Dec 2026** | Singapore preview (50 clients, awake) | 300/300 · 2/2 replayed | p95 `329 ms` · max `435 ms` | `143 ms` |
| **21 Dec 2026** | Local Redis (2 hubs, 50 clients) | 300/300 | max `11 ms` | — |
| **22 Dec 2026** | Local upgrade (2 hubs, 18 tests + UI) | 300/300 · 2/2 replayed | p95 `6 ms` · max `9 ms` | `7 ms` |
| **22 Dec 2026** | Final release (Local · 25/25 tests + UI) | 300/300 · 2/2 replayed | p95 `12 ms` · max `13 ms` | `9 ms` |
| **22 Dec 2026** | Final release (Public Render `31c4867`, awake) | 300/300 · 2/2 replayed | p95 `147 ms` · max `148 ms` | `19 ms` |

<details>
<summary>Detailed verification &amp; deployment notes</summary>

- **21 Dec 2026 (Singapore preview):** Clock offset bounded between `+52` and `+150 ms` on an awake instance. Verified Gemini commentary, weather refusal, `403` fan simulation, `422` abuse rejection, and offline reload in Chrome.
- **22 Dec 2026 (Final release):** `25/25` Node tests and the Chrome UI suite passed. An isolated local 2,500-ball mixed replay check (8 simultaneous `since=0` replay clients + 25 live WS clients + 30 signed-in API calls) delivered `2,505/2,505` per replay client and `125/125` live balls (`14 ms` p95/max), and a disposable local SQLite restart verified session, chat, sequence, and pick settlement survival. On the awake public Render preview (`31c4867`), live Gemini inference was confirmed across commentary, `X-Answer-Source: model-routed` Ask paraphrases, chat moderation, and both Game 1 innings summaries (`ai: true`), and deployed PWA offline reload/reconnect verified zero private data in `localStorage.snapshot` or Service Worker cache (`krikbuzz-3`).

### Deployment

The Dockerfile starts one Node process. Mount persistent, writable storage at `/data`, use an always-on instance, route HTTPS and WebSocket upgrades to the same port, and set the health path to `/api/health`. Check write permissions for the container's `node` user. A sleeping service or ephemeral disk is suitable only for previews. Size storage for more than 33,000 new rows a day plus chat, indexes and WAL. Back up the database and check free space. Keep one simulator running per database.

Open a clean browser window, verify a new ball within three seconds, and sign up with a fresh account. Set a model key on the host, confirm live events later acquire `ai:true` in stored history, test abuse rejection and verify a refusal. Check a restart preserves the sequence. See [ARCHITECTURE.md](ARCHITECTURE.md) for replay, contracts and trade-offs.

</details>

---

## AI Usage Log

- **21 December 2026 (OpenAI Codex & Image Generation):** OpenAI Codex assisted with the scoring engine, persistence, WebSocket replay, API, frontend, AI adapter, tests, deployment configuration and documentation. OpenAI image generation produced the fictional batter artwork. The match data is simulated locally. The optional runtime model receives delivery fields, computed facts and questions or chat text. Tokens, login details and account identifiers are excluded from model prompts. Never include personal information in public chat.
- **22 December 2026 (OpenAI Codex):** Assisted with shared match statistics, deterministic question handling, validated commentary rotation, per-feature cooldowns, UI and accessibility changes, regression tests, match questions, seed commentary recovery, reconnect recaps, contextual prompts, and concurrent prediction and replay tests.
- **22 December 2026 (Google Antigravity):** Assisted with read-only architecture/UX review, final release verification (local 25/25 suite, disposable SQLite restart and 2,500-ball mixed-replay checks, live Render PWA offline/AI verification), and `README.md` documentation polish.

Inter, Space Grotesk and Lucide licenses are in [`licenses/`](licenses).
