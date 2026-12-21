import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  deliver,
  nextPick,
  batting,
  points,
  bucketFor,
} from '../public/cricket.js'
const play = (line, b = null) =>
  line.split(' ').reduce((s, o) => deliver(s, o), b)
test('illegal opening ball locks over without advancing the legal count', () => {
  let b = play('Wd Nb Wd')
  assert.deepEqual(nextPick(b), { game: 1, innings: 1, over: 2 })
  assert.equal(b.overs, '0.0')
  assert.equal(b.freeHit, true)
  b = play('1 2 0 4 W 6', b)
  assert.deepEqual(
    [b.runs, b.wickets, b.overs, b.runRate, b.overRuns, b.seq],
    [16, 1, '1.0', 16, 16, 9],
  )
  assert.equal(deliver(b, '2').overRuns, 2)
})
test('striker rotations, balls faced and extras', () => {
  let a = deliver(null, '1'),
    b = deliver(a, 'Wd'),
    c = deliver(b, '4')
  assert.notEqual(a.batter, b.batter)
  assert.deepEqual(
    batting([a, b, c]).map((p) => [p.balls, p.runs]),
    [
      [1, 1],
      [1, 4],
    ],
  )
  assert.equal(play('0 0 0 1', c).striker, 1)
})
test('all out, chase on wide, then a new game with a continuous cursor', () => {
  const end = play(Array(10).fill('W').join(' '))
  assert.equal(end.ended, true)
  const chase = deliver(end, 'Wd')
  assert.equal(chase.ended, true)
  assert.equal(chase.target, 1)
  const next = deliver(chase, '0')
  assert.deepEqual([next.seq, next.innings, next.game], [12, 1, 2])
})
test('20-over limit, correct bucket boundaries and distance scoring', () => {
  const b = play(Array(120).fill('1').join(' '))
  assert.equal(b.ended, true)
  assert.equal(deliver(b, '0').target, 121)
  assert.deepEqual([5, 6, 10, 11].map(bucketFor), [
    '0-5',
    '6-10',
    '6-10',
    '11+',
  ])
  assert.deepEqual(
    [0, 6, 11].map((n) => points('0-5', n)),
    [10, 3, 0],
  )
})
