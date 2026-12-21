import { WebSocket } from 'ws'
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
const hosts = (process.argv[2] || 'http://127.0.0.1:3000')
  .split(',')
  .map((h) => h.replace(/\/$/, ''))
const path = '/api/matches/demo/'
async function get(part) {
  const res = await fetch(hosts[0] + path + part)
  assert.ok(res.ok)
  return res.json()
}
const { balls } = await get('state')
const start = balls.at(-1).seq
const times = []
const arrivals = new Map()
const sockets = []
function watch(n, since, end) {
  return new Promise((resolve, reject) => {
    const host = hosts[n % hosts.length].replace(/^http/, 'ws')
    const ws = new WebSocket(host + '/ws?matchId=demo&since=' + since)
    sockets.push(ws)
    let cursor = since
    ws.on('error', reject)
    ws.on('message', (raw) => {
      const b = JSON.parse(raw)
      if (b.type !== 'ball') return
      try {
        assert.equal(b.seq, ++cursor)
        if (b.seq > start && n < 50) {
          const now = Date.now()
          times.push(now - b.time)
          const seen = arrivals.get(cursor) || []
          seen.push(now)
          arrivals.set(cursor, seen)
        }
        if (cursor === end) {
          ws.close()
          resolve(cursor)
        }
      } catch (e) {
        reject(e)
      }
    })
  })
}
const timer = setTimeout(() => {
  console.error('Missing deliveries')
  process.exit(1)
}, 35000)
try {
  const clients = Array.from({ length: 50 }, (_, i) =>
    watch(i, start, start + 6),
  )
  const checkpoint = await watch(50, start, start + 1)
  await sleep(5800)
  const snapshot = await get('balls?since=' + checkpoint)
  assert.ok(snapshot.balls.length >= 2)
  assert.deepEqual(
    snapshot.balls.map((b) => b.seq),
    snapshot.balls.map((_, i) => checkpoint + i + 1),
  )
  await Promise.all([...clients, watch(50, checkpoint, start + 6)])
  assert.equal(times.length, 300)
  const spread = Math.max(
    ...[...arrivals.values()].map((a) => Math.max(...a) - Math.min(...a)),
  )
  times.sort((a, b) => a - b)
  console.log({
    clients: 50,
    deliveries: times.length,
    missedAndReplayed: snapshot.balls.length,
    p95ms: times[284],
    maxMs: times.at(-1),
    maxFanoutSpreadMs: spread,
  })
  assert.ok(
    times.at(-1) < 1000 && times[0] >= -10,
    'Check latency and host clock synchronization.',
  )
} finally {
  clearTimeout(timer)
  sockets.forEach((w) => w.terminate())
}
