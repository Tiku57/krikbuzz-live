# How a ball reaches the fan

```mermaid
flowchart LR
  Clock[2.6 second timer] --> Engine[Delivery reducer]
  Admin[Admin simulation] --> Engine
  Engine --> Tx[Immediate transaction]
  Tx --> DB[(SQLite WAL)]
  Tx -->|after commit| Hub[WebSocket hub]
  Hub -->|ball first| Browser
  Tx -->|async| AI[Constrained commentary]
  AI -->|validated line| DB
  AI -->|patch by seq| Hub
  Browser -->|HTTP| API[Node HTTP API]
  API --> DB
  API -->|moderation and question routing| Model[Chat completions]
  AI --> Model
  DB -->|ordered replay| Hub
  Hub -->|optional| Redis[(Redis pub/sub)]
  Redis --> Hub2[Second hub]
  DB -->|shared local file| Hub2
  Hub2 --> Fans[Other fans]
```

## Interfaces

| Method | Path | Result or input |
| --- | --- | --- |
| GET | /api/health | `{"status":"ok"}` |
| POST | /api/auth/signup | email, password, name → token and user |
| POST | /api/auth/login | email, password → token and user |
| POST | /api/auth/logout | revoke bearer session |
| GET | /api/matches | matches array with current game, innings and next prediction |
| GET | /api/matches/demo/state | compact current-game bootstrap, recent messages, leaderboard, picks and summaries |
| GET | /api/matches/demo/balls?since=42 | all persisted balls strictly after 42 in ascending order, up to request start |
| WS | /ws?matchId=demo&since=42 | replay, ready, then live. Dispatch on type. Only ball events advance the cursor. |
| POST | /api/matches/demo/predictions | bearer, innings, over and bucket. Optional game rejects stale calls after a reset. |
| GET | /api/matches/demo/leaderboard | leaderboard array ordered by points, correct calls and user ID |
| GET / POST | /api/matches/demo/chat | recent messages / bearer plus text up to 280 characters |
| POST | /api/matches/demo/ask | question → answer and the last sequence used |
| POST | /api/matches/demo/simulate | operator bearer only, immediately adds a delivery |
| POST | /api/matches/demo/push | signed-in browser subscription with an allowed provider endpoint |

## Storage and consistency

- `users` has a unique email, public name, salted password hash and role. `sessions` maps a token digest to a user and expiry. Sign-up always creates a fan.
- `balls` uses a stream-wide integer primary key. Each row records game, innings and a JSON delivery snapshot including striker, partner, bowling player, outcome and counters. Replay is an indexed range read. A game index bounds scorecard work. Commentary can be patched after insertion.
- `picks` uses the composite key (userId, game, innings, over). Null points mean pending. Both the prediction check and each delivery use BEGIN IMMEDIATE. The winner of that database write lock establishes whether the first ball has happened. A late call returns 409. The ball transaction also settles picks once, including a chase ending mid-over. A future pick for an over never played is void.
- `attempts` reserves a chat slot before asynchronous moderation. `chat` stores accepted text only. `summaries` stores three highlights per innings. `subscriptions` stores browser push data and is never exposed by the public state route.

This is a limited-overs simulator. It models one extra per wide or no-ball, no byes, no run-outs and no wickets on a free hit. It rotates five bowlers. The over field is one-based while the display uses completed overs and legal deliveries. An opening wide locks the over even though the legal count stays at zero. A game boundary resets score and player state, never the sequence.

## Reconnection and failures

Suppose a phone last accepted 91. It requests `since=91`. The hub sets a replay flag, pages the database in ascending order and advances a private cursor. During replay broadcasts skip that socket. The next page also includes live arrivals committed during the previous page. The last short read and the switch to live run in the same synchronous callback. On a primary process, another timer cannot run between them. On the secondary, a Redis event can be delayed, so a gap triggers a read from SQLite and a 400 ms repair scan catches a lost final publish. Duplicates at or below the cursor are ignored.

The browser reconnects with backoff and checks contiguity itself. It refreshes non-ball state after ready. Chat and commentary patches have weaker delivery guarantees than balls. Heartbeats remove dead sockets. A slow consumer exceeding the send buffer bound must reconnect. The service worker caches only static assets. The last scorecard snapshot is in local storage. Private API responses are excluded from the cache.

## AI boundary

The transaction stores a deterministic description before sending the ball. A separate model call composes one line from clauses valid for that outcome. Unrecognized text is discarded. Because only outcome-specific, context-free clauses pass validation, later deliveries of the same outcome can reuse that model line without carrying over names or scores. Concurrent cache misses share one promise. A successful patch updates the row and emits a commentary event with the same sequence.

For questions, the server aggregates stored balls first. Known questions route deterministically. A model may select a permitted fact for a supported paraphrase. It cannot write answer text or numbers. Unknown questions, including future winners, receive a refusal. This reduces hallucinations at the cost of narrower coverage. Classification may still pick a wrong intent. Moderation uses an early abuse filter and, when configured, requires a SAFE verdict. Invalid provider responses fail closed. Each request has a timeout.

## First bottlenecks at 100,000 fans

The producer is cheap. Socket buffers, file descriptors, network egress and reconnect storms dominate. A 600-byte event to 100,000 fans is 60 MB per delivery before TLS and framing. At one ball every 2.6 seconds that averages about 23 MB/s with a much higher synchronous burst. Replaying thousands of rows separately for each fan competes with live traffic. Synchronous SQLite, a global leaderboard aggregate and unbounded provider demand become additional bottlenecks.

For that scale, partition by match, use one fenced producer per partition and persist events in a replicated database with a transactional outbox. Use regional WebSocket workers, a bounded recent-event cache, cursor-based durable recovery, scheduled fan-out batches, slow-client eviction and jitter. Move chat limits to atomic shared counters, maintain ranked scores incrementally and bound AI queues separately. Measure p99 end-to-end delivery, event loop lag, send queue sizes, cursor gaps, database wait and model failures. The included Redis mode demonstrates two processes on one host. It does not solve multi-host storage or producer failover.
