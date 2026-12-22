import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { deliver, points, buckets, nextPick } from '../public/cricket.js'
import { fallback } from './ai.js'
const derive = promisify(scrypt)
const digest = (s) => createHash('sha256').update(s).digest('hex')
export function check(ok, status, message) {
  if (!ok) throw Object.assign(Error(message), { status })
}
export function store(path) {
  mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
 CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,email TEXT UNIQUE,name TEXT,hash TEXT,role TEXT);
 CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,userId INTEGER REFERENCES users,expires INTEGER);
 CREATE TABLE IF NOT EXISTS balls(seq INTEGER PRIMARY KEY,game INTEGER,innings INTEGER,data TEXT);
 CREATE INDEX IF NOT EXISTS by_game ON balls(game,innings,seq);
 CREATE TABLE IF NOT EXISTS picks(userId INTEGER REFERENCES users, game INTEGER,innings INTEGER,over INTEGER,bucket TEXT,points INTEGER,PRIMARY KEY(userId,game,innings,over));
 CREATE INDEX IF NOT EXISTS by_over ON picks(game,innings,over);
 CREATE TABLE IF NOT EXISTS chat(id INTEGER PRIMARY KEY,userId INTEGER REFERENCES users,text TEXT,time INTEGER);
 CREATE TABLE IF NOT EXISTS attempts(userId INTEGER,time INTEGER);
 CREATE TABLE IF NOT EXISTS summaries(game INTEGER,innings INTEGER,data TEXT,PRIMARY KEY(game,innings));
 CREATE TABLE IF NOT EXISTS subscriptions(endpoint TEXT PRIMARY KEY,data TEXT);
 `)
  const sql = (s) => db.prepare(s)
  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      db.exec('COMMIT')
      return result
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
  }
  async function auth(mode, body) {
    const email = String(body.email || '')
      .trim()
      .toLowerCase()
    const password = body.password
    const name = typeof body.name === 'string' ? body.name.trim() : ''
    check(
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254,
      400,
      'Enter a valid email.',
    )
    check(
      typeof password === 'string' &&
        password.length >= 8 &&
        password.length <= 128,
      400,
      'Password must be 8–128 characters.',
    )
    let row = sql('SELECT * FROM users WHERE email=?').get(email)
    if (mode === 'admin' && row?.role === 'admin') return
    if (mode === 'login') {
      const [salt, hash] = row?.hash.split('.') ?? ['none', '']
      const key = await derive(password, salt, 64)
      check(
        row && timingSafeEqual(key, Buffer.from(hash, 'hex')),
        401,
        'Invalid email or password.',
      )
    } else {
      check(
        ['signup', 'admin'].includes(mode) &&
          name.length > 0 &&
          name.length <= 32,
        400,
        'Enter a name of up to 32 characters.',
      )
      const salt = randomBytes(16).toString('hex')
      const hash =
        salt + '.' + (await derive(password, salt, 64)).toString('hex')
      const role = mode === 'admin' ? 'admin' : 'fan'
      const result = sql(
        'INSERT OR IGNORE INTO users(email,name,hash,role) VALUES(?,?,?,?)',
      ).run(email, name, hash, role)
      check(result.changes, 409, 'Email already registered.')
      if (role === 'admin') return
      row = { id: result.lastInsertRowid, name, email, role }
    }
    const token = randomBytes(32).toString('hex')
    sql('DELETE FROM sessions WHERE expires<=?').run(Date.now())
    sql('INSERT INTO sessions VALUES(?,?,?)').run(
      digest(token),
      row.id,
      Date.now() + 7 * 86400000,
    )
    const { id, role } = row
    return { token, user: { id, name: row.name, email, role } }
  }
  const user = (token) =>
    sql(
      'SELECT id,name,email,role FROM users JOIN sessions ON users.id=sessions.userId WHERE token=? AND expires>?',
    ).get(digest(token), Date.now())
  const last = () =>
    JSON.parse(
      sql('SELECT data FROM balls ORDER BY seq DESC LIMIT 1').get()?.data ??
        'null',
    )
  const decode = (rows) => rows.map((row) => JSON.parse(row.data))
  const since = (seq, limit = 256) =>
    decode(
      sql('SELECT data FROM balls WHERE seq>? ORDER BY seq LIMIT ?').all(
        seq,
        limit,
      ),
    )
  const game = (n) =>
    decode(sql('SELECT data FROM balls WHERE game=? ORDER BY seq').all(n))
  function tick(outcome) {
    return transaction(() => {
      const b = deliver(last(), outcome)
      b.commentary = fallback(b)
      b.ai = false
      sql('INSERT INTO balls VALUES(?,?,?,?)').run(
        b.seq,
        b.game,
        b.innings,
        JSON.stringify(b),
      )
      if (b.overEnd || b.ended) {
        const args = [b.game, b.innings, b.over]
        for (const bucket of buckets)
          sql(
            'UPDATE picks SET points=? WHERE game=? AND innings=? AND over=? AND bucket=? AND points IS NULL',
          ).run(points(bucket, b.overRuns), ...args, bucket)
        if (b.ended)
          sql(
            'DELETE FROM picks WHERE game=? AND innings=? AND points IS NULL',
          ).run(b.game, b.innings)
      }
      return b
    })
  }
  function predict(id, pick) {
    return transaction(() => {
      const { game, innings, over } = nextPick(last())
      check(
        Number.isInteger(pick.innings) && Number.isInteger(pick.over),
        400,
        'Innings and over must be integers.',
      )
      check(buckets.includes(pick.bucket), 400, 'Invalid bucket.')
      check(
        innings === pick.innings &&
          over === pick.over &&
          (pick.game === undefined || game === pick.game),
        409,
        'That over is locked. Try the next one.',
      )
      check(
        sql('INSERT OR IGNORE INTO picks VALUES(?,?,?,?,?,NULL)').run(
          id,
          game,
          innings,
          over,
          pick.bucket,
        ).changes,
        409,
        'You already called this over.',
      )
      return { game, innings, over, bucket: pick.bucket }
    })
  }
  function leaderboard() {
    return sql(`SELECT id AS userId,name,SUM(points) AS points,COUNT(*) AS played,SUM(points=10) AS correct
    FROM users JOIN picks ON users.id=picks.userId WHERE points IS NOT NULL
    GROUP BY id ORDER BY points DESC,correct DESC,id LIMIT 100`).all()
  }
  function reserve(id) {
    transaction(() => {
      const now = Date.now()
      sql('DELETE FROM attempts WHERE time<=?').run(now - 10000)
      check(
        sql('SELECT count(*) AS n FROM attempts WHERE userId=?').get(id).n < 5,
        429,
        'Five messages per 10 seconds. Try again shortly.',
      )
      sql('INSERT INTO attempts VALUES(?,?)').run(id, now)
    })
  }
  function addChat(u, text) {
    const time = Date.now()
    const id = sql('INSERT INTO chat(userId,text,time) VALUES(?,?,?)').run(
      u.id,
      text,
      time,
    ).lastInsertRowid
    return { id, userId: u.id, name: u.name, text, time }
  }
  const chats = () =>
    sql(
      'SELECT chat.id,userId,name,text,time FROM chat JOIN users ON users.id=chat.userId ORDER BY chat.id DESC LIMIT 60',
    )
      .all()
      .reverse()
  return {
    db,
    sql,
    transaction,
    user,
    auth,
    last,
    tick,
    game,
    since,
    predict,
    leaderboard,
    reserve,
    addChat,
    chats,
    digest,
  }
}
