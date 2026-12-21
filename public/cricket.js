// Each game is a fresh T20. The delivery sequence belongs to the stream, never to a game.
export const teams = {
  IND: [
    'Rohit Sharma',
    'Shubman Gill',
    'Virat Kohli',
    'Suryakumar Yadav',
    'Rishabh Pant',
    'Hardik Pandya',
    'Ravindra Jadeja',
    'Axar Patel',
    'Kuldeep Yadav',
    'Jasprit Bumrah',
    'Arshdeep Singh',
  ],
  AUS: [
    'Travis Head',
    'Mitchell Marsh',
    'Steve Smith',
    'Glenn Maxwell',
    'Josh Inglis',
    'Tim David',
    'Marcus Stoinis',
    'Pat Cummins',
    'Mitchell Starc',
    'Adam Zampa',
    'Josh Hazlewood',
  ],
}
export const buckets = ['0-5', '6-10', '11+']
export const bucketFor = (runs) => buckets[runs <= 5 ? 0 : runs <= 10 ? 1 : 2]
export function points(bucket, runs) {
  return [10, 3, 0][
    Math.abs(buckets.indexOf(bucket) - buckets.indexOf(bucketFor(runs)))
  ]
}
export function start(game = 1, innings = 1, target = null) {
  const team = innings === 1 ? 'IND' : 'AUS'
  return {
    game,
    innings,
    team,
    target,
    runs: 0,
    wickets: 0,
    legal: 0,
    overs: '0.0',
    runRate: 0,
    striker: 0,
    partner: 1,
    overRuns: 0,
    freeHit: false,
    ended: false,
  }
}
export function nextState(last) {
  if (!last) return start()
  if (!last.ended) return last
  return last.innings === 1
    ? start(last.game, 2, last.runs + 1)
    : start(last.game + 1)
}
// Over numbers in predictions are one-based. An illegal first delivery also locks the over.
export function nextPick(last) {
  const s = nextState(last)
  let over = s.legal === 0 && !s.seq ? 1 : s.over + 1
  if (over <= 20) return { game: s.game, innings: s.innings, over }
  return s.innings === 1
    ? { game: s.game, innings: 2, over: 1 }
    : { game: s.game + 1, innings: 1, over: 1 }
}
export function draw(s) {
  const x = Math.random()
  if (x < 0.035) return 'Wd'
  if (x < 0.05) return 'Nb'
  if (x < 0.096 && !s.freeHit) return 'W'
  if (x < 0.41) return '0'
  if (x < 0.735) return '1'
  if (x < 0.84) return '2'
  if (x < 0.85) return '3'
  return x < 0.95 ? '4' : '6'
}
export function deliver(last, forced, time = Date.now()) {
  const s = nextState(last)
  const outcome = forced ?? draw(s)
  const extra = ['Wd', 'Nb'].includes(outcome)
  const wicket = outcome === 'W'
  if (
    !['0', '1', '2', '3', '4', '6', 'W', 'Wd', 'Nb'].includes(outcome) ||
    (s.freeHit && wicket)
  )
    throw Error('Invalid delivery')
  const added = extra ? 1 : wicket ? 0 : Number(outcome)
  const over = Math.floor(s.legal / 6) + 1
  const legal = s.legal + Number(!extra)
  const overEnd = !extra && legal % 6 === 0
  const runs = s.runs + added,
    wickets = s.wickets + Number(wicket)
  const ended =
    wickets === 10 || legal === 120 || (s.target !== null && runs >= s.target)
  let { striker, partner } = s
  const batter = teams[s.team][striker]
  const bowler = teams[s.team === 'IND' ? 'AUS' : 'IND'][10 - ((over - 1) % 5)]
  if (wicket && !ended) striker = wickets + 1
  if (!extra && added % 2) [striker, partner] = [partner, striker]
  if (overEnd && !ended) [striker, partner] = [partner, striker]
  return {
    type: 'ball',
    matchId: 'demo',
    seq: (last?.seq ?? 0) + 1,
    time,
    game: s.game,
    innings: s.innings,
    team: s.team,
    target: s.target,
    over,
    ball: (s.legal % 6) + 1,
    batter,
    bowler,
    outcome,
    added,
    isLegal: !extra,
    runs,
    wickets,
    legal,
    overs: Math.floor(legal / 6) + '.' + (legal % 6),
    runRate: legal ? Number(((runs * 6) / legal).toFixed(2)) : 0,
    striker,
    partner,
    freeHit: outcome === 'Nb' || (s.freeHit && extra),
    overRuns: (s.over === over ? s.overRuns : 0) + added,
    overEnd,
    ended,
  }
}
export function batting(balls) {
  const stats = new Map()
  for (const b of balls) {
    if (!stats.has(b.batter))
      stats.set(b.batter, {
        name: b.batter,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        out: false,
      })
    const p = stats.get(b.batter)
    if (b.outcome !== 'Wd') p.balls++
    if (b.isLegal) p.runs += b.added
    if (b.outcome === '4') p.fours++
    if (b.outcome === '6') p.sixes++
    if (b.outcome === 'W') p.out = true
  }
  return [...stats.values()]
}
