import test from 'node:test'
import assert from 'node:assert/strict'
import { deliver } from '../public/cricket.js'
import { createServer } from 'node:http'
import { once } from 'node:events'
test('OpenAI-compatible calls, fail-closed moderation and invented-stat rejection', async (t) => {
  const replies = [
    'FOUR! the ball reaches the rope.',
    'hit 999 metres',
    '999',
    'BLOCK',
    'SAFE',
    'maybe',
    'best,fours,top',
  ]
  const server = createServer(async (req, res) => {
    assert.equal(req.url, '/v1/chat/completions')
    let text = ''
    for await (const chunk of req) text += chunk
    assert.equal(JSON.parse(text).messages.length, 2)
    res.end(
      JSON.stringify({ choices: [{ message: { content: replies.shift() } }] }),
    )
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  process.env.AI_BASE_URL = 'http://127.0.0.1:' + server.address().port + '/v1'
  process.env.AI_API_KEY = crypto.randomUUID()
  const ai = await import('../src/ai.js')
  const b = deliver(null, '4')
  assert.equal(await ai.commentary(b), 'FOUR! the ball reaches the rope.')
  assert.equal(await ai.commentary(b), null)
  assert.match(await ai.ask('Who is the top scorer?', [b]), /4 runs/)
  assert.ok(await ai.abusive('a subtle insult'))
  assert.equal(await ai.abusive('Nice shot'), false)
  await assert.rejects(() => ai.abusive('Hi'), { status: 503 })
  const summary = await ai.summary([b])
  assert.equal(summary.highlights.length, 3)
  assert.equal(summary.ai, true)
  assert.equal(replies.length, 0)
})
