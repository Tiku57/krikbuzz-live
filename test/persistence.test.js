import test from 'node:test'
import assert from 'node:assert/strict'
import { store } from '../src/store.js'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
test('restart keeps session, chat, last ball, pick and over lock', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'krikbuzz-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'test.sqlite')
  const s = store(path)
  return s
    .auth('signup', {
      name: 'Fan',
      password: crypto.randomUUID(),
      email: 'fan@example.test',
    })
    .then(({ token, user }) => {
      s.tick('1')
      const pick = { innings: 1, over: 2, bucket: '0-5' }
      s.predict(user.id, pick)
      s.addChat(user, 'Well played!')
      s.db.close()
      const fresh = store(path)
      assert.equal(fresh.last().seq, 1)
      assert.equal(fresh.user(token).id, user.id)
      assert.equal(fresh.chats()[0].text, 'Well played!')
      assert.throws(() => fresh.predict(user.id, pick), { status: 409 })
      for (let i = 0; i < 11; i++) fresh.tick('0')
      assert.equal(fresh.leaderboard()[0].points, 10)
      fresh.db.close()
    })
})
