// Pure projections of recorded deliveries, shared by the browser and the API.
import { batting, teams, points } from './cricket.js'

export const overs = (legal) => Math.floor(legal / 6) + '.' + (legal % 6)

export function bowling(balls) {
  const rows = new Map()
  for (const b of balls) {
    const p = rows.get(b.bowler) ?? {
      name: b.bowler,
      legal: 0,
      runs: 0,
      wickets: 0,
    }
    p.legal += Number(b.isLegal)
    p.runs += b.added
    p.wickets += Number(b.outcome === 'W')
    rows.set(p.name, p)
  }
  return [...rows.values()]
}

export function crease(balls) {
  const b = balls.at(-1)
  if (!b || b.ended) return []
  const players = batting(balls.filter((x) => x.innings === b.innings))
  return [b.striker, b.partner].map((index) => {
    const name = teams[b.team][index]
    return (
      players.find((p) => p.name === name) ?? {
        name,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        out: false,
      }
    )
  })
}

export function partnership(balls) {
  const b = balls.at(-1)
  if (!b || b.ended) return null
  const fall = balls.findLast(
    (x) => x.innings === b.innings && x.outcome === 'W',
  )
  return {
    runs: b.runs - (fall?.runs ?? 0),
    balls: b.legal - (fall?.legal ?? 0),
  }
}

export function chase(b) {
  if (!b?.target || b.ended) return null
  const runs = b.target - b.runs,
    left = 120 - b.legal
  return { runs, left, required: ((runs * 6) / left).toFixed(2) }
}

// A stand includes extras and the wicket delivery, and never crosses innings.
export function highestStand(balls) {
  let best, stand
  for (const b of balls) {
    if (!stand || stand.innings !== b.innings)
      stand = { innings: b.innings, team: b.team, runs: 0, legal: 0 }
    stand.runs += b.added
    stand.legal += Number(b.isLegal)
    if (!best || stand.runs > best.runs) best = { ...stand }
    if (b.outcome === 'W' || b.ended) stand = null
  }
  return best
}

// Reconnect may miss a commentary patch. Never move the delivery cursor here.
export function reconcileCommentary(buffer, fresh) {
  const updates = new Map(fresh.filter((b) => b.ai).map((b) => [b.seq, b]))
  const changed = []
  for (const b of buffer) {
    const update = updates.get(b.seq)
    if (
      !update ||
      b.time !== update.time ||
      (b.ai && b.commentary === update.commentary)
    )
      continue
    b.ai = true
    b.commentary = update.commentary
    changed.push(b)
  }
  return changed
}

// Accumulate across interrupted replay handshakes, including game changes.
// Retain at most one game's worth of recent lines for the recap dialog.
export function addMissed(recap, b, picks) {
  recap.count++
  recap.runs += b.added
  recap.wickets += Number(b.outcome === 'W')
  if (b.overEnd || b.ended) {
    const pick = picks.find(
      (p) =>
        p.points == null &&
        p.game === b.game &&
        p.innings === b.innings &&
        p.over === b.over,
    )
    if (pick) recap.reward += points(pick.bucket, b.overRuns)
  }
  recap.recent.push(b)
  if (recap.recent.length > 250) recap.recent.shift()
}

export function newRecap(before) {
  return { before, count: 0, runs: 0, wickets: 0, reward: 0, recent: [] }
}
