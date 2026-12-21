import { WebSocketServer, WebSocket } from 'ws'
import Redis from 'ioredis'

export function hub(server, store, redisUrl) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 })
  const channel = 'krikbuzz:demo'
  const source = crypto.randomUUID()
  const pub = redisUrl
    ? new Redis(redisUrl, { enableOfflineQueue: false })
    : null
  const sub = pub?.duplicate({ enableOfflineQueue: true })
  for (const client of [pub, sub])
    client?.on('error', () => console.warn('Redis unavailable'))
  function send(ws, payload) {
    if (ws.readyState !== WebSocket.OPEN) return
    if (ws.bufferedAmount > 2 * 1024 * 1024)
      return ws.close(1013, 'Reconnect to resume')
    ws.send(payload)
  }
  // The cursor is per socket. Never send a newer ball across a gap.
  function replay(ws) {
    if (ws.readyState !== WebSocket.OPEN) return
    if (ws.bufferedAmount > 512 * 1024) return setTimeout(() => replay(ws), 25)
    const batch = store.since(ws.cursor, 128)
    for (const b of batch) {
      send(ws, JSON.stringify(b))
      ws.cursor = b.seq
    }
    if (batch.length === 128) return setImmediate(() => replay(ws))
    // No async boundary between checking the last batch and switching to live.
    ws.replaying = false
    send(ws, JSON.stringify({ type: 'ready', seq: ws.cursor }))
  }
  function broadcast(event) {
    const payload = JSON.stringify(event)
    for (const ws of wss.clients) {
      if (ws.replaying) continue
      if (event.type === 'ball') {
        if (event.seq <= ws.cursor) continue
        if (event.seq !== ws.cursor + 1) {
          ws.replaying = true
          replay(ws)
          continue
        }
        ws.cursor = event.seq
      }
      send(ws, payload)
    }
  }
  sub?.subscribe(channel).catch(() => console.warn('Redis connecting'))
  sub?.on('message', (_, raw) => {
    const msg = JSON.parse(raw)
    if (msg.source !== source) broadcast(msg.event)
  })
  function publish(event) {
    broadcast(event)
    pub?.publish(channel, JSON.stringify({ source, event })).catch(() => {})
  }
  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://localhost')
    const since = url.searchParams.get('since')
    const max = store.last()?.seq ?? 0
    if (
      url.pathname !== '/ws' ||
      url.searchParams.get('matchId') !== 'demo' ||
      (since !== null && !/^\d+$/.test(since))
    )
      return socket.destroy()
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.on('error', () => ws.terminate())
      if (Number(since) > max) return ws.close(4001, 'Reset stream cursor')
      ws.on('pong', () => (ws.alive = true))
      ws.alive = true
      ws.cursor = since === null ? max : Number(since)
      ws.replaying = true
      replay(ws)
    })
  })
  const ping = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.alive) ws.terminate()
      else {
        ws.alive = false
        ws.ping()
      }
    }
  }, 15000)
  // Pub/sub is ephemeral. A co-located secondary repairs even a lost final publish.
  const repair =
    redisUrl &&
    setInterval(() => {
      if (!wss.clients.size) return
      const high = store.last()?.seq || 0
      for (const ws of wss.clients)
        if (!ws.replaying && ws.cursor < high) {
          ws.replaying = true
          replay(ws)
        }
    }, 400)
  return {
    publish,
    close() {
      clearInterval(ping)
      clearInterval(repair)
      for (const ws of wss.clients) ws.terminate()
      wss.close()
      pub?.disconnect()
      sub?.disconnect()
    },
  }
}
