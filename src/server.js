import http from 'node:http'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { once } from 'node:events'
import * as webpush from 'web-push'
import { store, check } from './store.js'
import { hub } from './hub.js'
import { nextPick, teams } from '../public/cricket.js'
import * as ai from './ai.js'

const mime = {
  js: 'text/javascript',
  css: 'text/css',
  html: 'text/html',
  jpg: 'image/jpeg',
  svg: 'image/svg+xml',
  woff2: 'font/woff2',
  webmanifest: 'application/manifest+json',
  png: 'image/png',
}
function asset(path, res) {
  const file = path === '/' ? 'index.html' : path.slice(1)
  const ext = file.split('.').pop()
  check(
    /^[a-zA-Z0-9.-]+$/.test(file) && Object.hasOwn(mime, ext),
    404,
    'Not found',
  )
  let data
  try {
    data = readFileSync(new URL('../public/' + file, import.meta.url))
  } catch {
    check(false, 404, 'Not found')
  }
  res.writeHead(200, { 'Content-Type': mime[ext], 'Cache-Control': 'no-cache' })
  res.end(data)
}
async function body(req) {
  let raw = ''
  req.setEncoding('utf8')
  for await (const chunk of req) {
    raw += chunk
    check(raw.length <= 8192, 413, 'Message too long.')
  }
  try {
    const value = JSON.parse(raw || '{}')
    if (value && typeof value === 'object' && !Array.isArray(value))
      return value
  } catch {}
  check(false, 400, 'Expected a JSON object.')
}
function message(value, max) {
  check(
    typeof value === 'string' && value.trim() && value.length <= max,
    400,
    'Enter 1–' + max + ' characters.',
  )
  return value.trim()
}
function json(res, data) {
  res.writeHead(200, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
  })
  res.end(JSON.stringify(data))
}
// Stream a bounded snapshot in pages, even for full-history exports.
async function history(s, res, cursor) {
  check(
    /^\d+$/.test(cursor) && Number.isSafeInteger(Number(cursor)),
    400,
    'Invalid cursor.',
  )
  const high = s.last()?.seq ?? 0
  res.writeHead(200, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
  })
  res.write('{"balls":[')
  let first = true
  while (!res.destroyed && Number(cursor) < high) {
    const rows = s.since(Number(cursor), Math.min(256, high - Number(cursor)))
    if (!rows.length) break
    const ok = res.write((first ? '' : ',') + JSON.stringify(rows).slice(1, -1))
    first = false
    cursor = rows.at(-1).seq
    if (!ok) await once(res, 'drain', { signal: AbortSignal.timeout(15000) })
    else await new Promise((resolve) => setImmediate(resolve))
  }
  res.end(']}')
}
export async function createApp({
  path = process.env.DB_PATH || 'data/krikbuzz.sqlite',
  interval = 2600,
  seed = 48,
  redis = process.env.REDIS_URL,
  secondary = process.env.HUB_ONLY === '1',
} = {}) {
  const s = store(path)
  if (secondary && !redis) throw Error('Set REDIS_URL for HUB_ONLY')
  if (process.env.ADMIN_EMAIL && !secondary)
    await s.auth('admin', {
      email: process.env.ADMIN_EMAIL,
      password: process.env.ADMIN_PASSWORD,
      name: 'Operator',
    })
  if (!s.last() && !secondary) {
    for (let i = 0; i < seed; i++) s.tick()
  }
  // Keep a single Web Push identity alongside this installation's subscriptions.
  // An operator-supplied key pair takes precedence when migrating machines.
  s.db.exec(
    'CREATE TABLE IF NOT EXISTS push_identity(id INTEGER PRIMARY KEY, publicKey TEXT, privateKey TEXT)',
  )
  const identity = s.transaction(() => {
    const current = s.sql('SELECT * FROM push_identity WHERE id=1').get()
    if (current) return current
    const pair = webpush.generateVAPIDKeys()
    s.sql('INSERT INTO push_identity VALUES(1,?,?)').run(
      pair.publicKey,
      pair.privateKey,
    )
    return pair
  })
  const vapid = process.env.VAPID_PUBLIC_KEY || identity.publicKey
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT ||
      process.env.RENDER_EXTERNAL_URL ||
      'https://github.com/Tiku57/krikbuzz-live',
    vapid,
    process.env.VAPID_PUBLIC_KEY
      ? process.env.VAPID_PRIVATE_KEY
      : identity.privateKey,
  )
  const server = http.createServer(handler)
  const { publish, close } = hub(server, s, redis)
  let stopped = false
  // Seed and retry jobs share the same coalesced outcome pools as live balls.
  // Space startup work out. Never wait for a model in tick() or replay().
  const pending = new Set()
  function later(b, attempt, delay) {
    const job = setTimeout(() => {
      pending.delete(job)
      void enrich(b, attempt)
    }, delay)
    pending.add(job)
    job.unref()
  }
  async function enrich(b, attempt = 0) {
    const line = await ai.liveCall(b)
    if (stopped) return
    if (!line) {
      if (attempt < 2 && pending.size < 128)
        later(b, attempt + 1, 65000 * (attempt + 1))
      return
    }
    s.sql('UPDATE balls SET data=? WHERE seq=?').run(
      JSON.stringify({ ...b, commentary: line, ai: true }),
      b.seq,
    )
    publish({ type: 'commentary', seq: b.seq, commentary: line })
  }
  if (ai.configured && !secondary) {
    const end = s.last()?.seq || 0
    s.since(Math.max(0, end - 48), 48)
      .reverse()
      .filter((b) => !b.ai)
      .forEach((b, i) => later(b, 0, 250 + i * 1500))
  }
  async function summarize(b) {
    const result = await ai.summary(
      s.game(b.game).filter((x) => x.innings === b.innings),
    )
    if (stopped) return
    const event = {
      type: 'summary',
      game: b.game,
      innings: b.innings,
      ...result,
    }
    s.sql('INSERT OR REPLACE INTO summaries VALUES(?,?,?)').run(
      b.game,
      b.innings,
      JSON.stringify(event),
    )
    publish(event)
  }
  function tick(outcome) {
    const b = s.tick(outcome)
    publish(b)
    if (ai.configured) void enrich(b)
    if (b.ended) void summarize(b)
    if (b.overEnd || b.ended)
      publish({ type: 'leaderboard', leaderboard: s.leaderboard() })
    if (vapid && b.outcome === 'W') {
      for (const row of s.sql('SELECT * FROM subscriptions').all()) {
        webpush
          .sendNotification(
            JSON.parse(row.data),
            JSON.stringify({
              body:
                b.batter +
                ' is out! ' +
                b.team +
                ' ' +
                b.runs +
                '/' +
                b.wickets,
            }),
            { TTL: 30, timeout: 5000 },
          )
          .catch((err) => {
            if (!stopped && [404, 410].includes(err.statusCode))
              s.sql('DELETE FROM subscriptions WHERE endpoint=?').run(
                row.endpoint,
              )
          })
      }
    }
    return b
  }
  const timer = interval && !secondary ? setInterval(tick, interval) : null
  const requests = new Map()
  function limit(key, max) {
    const now = Date.now()
    const entry = requests.get(key)
    if (!entry || entry.until <= now)
      requests.set(key, { until: now + 60000, count: 1 })
    else check(++entry.count <= max, 429, 'Please wait a minute and try again.')
    if (requests.size > 1000)
      for (const [k, v] of requests) if (v.until <= now) requests.delete(k)
  }
  async function handler(req, res) {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; connect-src 'self' wss: ws:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    )
    try {
      const url = new URL(req.url, 'http://localhost')
      const route = url.pathname
      const get = req.method === 'GET'
      const post = req.method === 'POST'
      const send = (data) => json(res, data)
      if (get && !route.startsWith('/api/')) return asset(route, res)
      if (get && route === '/api/health') {
        res.setHeader('X-Server-Time', String(Date.now()))
        return send({ status: 'ok' })
      }
      const token = req.headers.authorization?.match(
        /^Bearer ([a-f0-9]{64})$/,
      )?.[1]
      const user = token ? s.user(token) : null
      const ip = req.socket.remoteAddress
      if (post && ['/api/auth/login', '/api/auth/signup'].includes(route)) {
        limit('auth' + ip, 60)
        return send(await s.auth(route.split('/').pop(), await body(req)))
      }
      if (post && route === '/api/auth/logout') {
        if (token)
          s.sql('DELETE FROM sessions WHERE token=?').run(s.digest(token))
        return send({ ok: true })
      }
      const last = s.last()
      if (get && route === '/api/matches')
        return send({
          matches: [
            {
              id: 'demo',
              name: 'India vs Australia',
              status: 'live',
              ...last,
              next: nextPick(last),
            },
          ],
        })
      check(route.startsWith('/api/matches/demo/'), 404, 'Unknown match.')
      const action = route.slice('/api/matches/demo/'.length)
      if (get && action === 'balls')
        return await history(s, res, url.searchParams.get('since') ?? '0')
      if (get && action === 'leaderboard')
        return send({ leaderboard: s.leaderboard() })
      if (get && action === 'chat') return send({ messages: s.chats() })
      if (get && action === 'state') {
        check(last, 503, 'The simulator is starting.')
        const picks = user
          ? s
              .sql(
                'SELECT * FROM picks WHERE userId=? AND game>=? ORDER BY game,innings,over',
              )
              .all(user.id, last.game)
          : []
        const summaries = s
          .sql(
            'SELECT data FROM summaries ORDER BY game DESC,innings DESC LIMIT 2',
          )
          .all()
          .map((r) => JSON.parse(r.data))
        return send({
          user,
          teams,
          balls: s.game(last.game),
          next: nextPick(last),
          picks,
          messages: s.chats(),
          leaderboard: s.leaderboard(),
          summaries,
          ai: ai.configured,
          vapid,
        })
      }
      check(post, 404, 'Unknown route.')
      const input = await body(req)
      if (action === 'ask') {
        limit('ask' + (user?.id || ip), 60)
        const current = s.last()
        const balls = current ? s.game(current.game) : []
        return send({
          answer: await ai.ask(message(input.question, 250), balls, () =>
            res.setHeader('X-Answer-Source', 'model-routed'),
          ),
          seq: balls.at(-1)?.seq ?? 0,
        })
      }
      check(user, 401, 'Sign in to continue.')
      if (action === 'simulate') {
        check(user.role === 'admin', 403, 'Admins only.')
        check(!secondary, 409, 'Use the simulator instance.')
        return send(tick())
      }
      if (action === 'predictions') return send(s.predict(user.id, input))
      if (action === 'chat') {
        const text = message(input.text, 280)
        s.reserve(user.id)
        check(!(await ai.abusive(text)), 422, 'Please keep chat respectful.')
        const data = s.addChat(user, text)
        publish({ type: 'chat', ...data })
        return send(data)
      }
      if (action === 'push' && vapid) {
        const { endpoint, keys } = input
        check(
          typeof endpoint === 'string' &&
            /^https:\/\/(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com)\//.test(
              endpoint,
            ) &&
            endpoint.length < 2048 &&
            typeof keys?.auth === 'string' &&
            /^[A-Za-z0-9_-]{22}$/.test(keys.auth) &&
            typeof keys?.p256dh === 'string' &&
            /^[A-Za-z0-9_-]{87}$/.test(keys.p256dh),
          400,
          'Unsupported push subscription.',
        )
        limit('push' + user.id, 10)
        try {
          // Build a local request without sending it to reject malformed keys now.
          webpush.generateRequestDetails({ endpoint, keys }, 'Wicket!', {
            TTL: 30,
          })
        } catch {
          check(false, 400, 'Invalid browser keys.')
        }
        if (input.remove)
          s.sql('DELETE FROM subscriptions WHERE endpoint=?').run(endpoint)
        else
          s.sql('INSERT OR REPLACE INTO subscriptions VALUES(?,?)').run(
            endpoint,
            JSON.stringify({ endpoint, keys }),
          )
        return send({ ok: true })
      }
      check(false, 404, 'Unknown route.')
    } catch (e) {
      if (res.headersSent) return res.destroy()
      if (!e.status) console.error(e.message)
      res.writeHead(e.status || 500, { 'Content-Type': 'application/json' })
      res.end(
        JSON.stringify({
          error: e.status ? e.message : 'Unexpected server error.',
        }),
      )
    }
  }
  return {
    s,
    server,
    tick,
    stop() {
      stopped = true
      for (const job of pending) clearTimeout(job)
      clearInterval(timer)
      close()
      server.close()
      s.db.close()
    },
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const app = await createApp()
  const port = Number(process.env.PORT || 3000)
  app.server.listen(port, process.env.HOST || '0.0.0.0', () =>
    console.log('Krikbuzz Live on port ' + port),
  )
  process.once('SIGTERM', app.stop)
}
