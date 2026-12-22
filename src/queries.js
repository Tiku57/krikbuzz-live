import { batting, teams } from '../public/cricket.js'
import {
  bowling,
  overs,
  crease,
  partnership,
  highestStand,
  chase,
} from '../public/stats.js'

export const refusal =
  'I can’t answer that from the recorded balls in this match.'
export const scoreLine = (b) =>
  b.team + ' ' + b.runs + '/' + b.wickets + ' after ' + b.overs + ' overs.'
const figures = (p) =>
  p.name +
  ' has taken ' +
  p.wickets +
  ' wicket' +
  (p.wickets === 1 ? '' : 's') +
  ' for ' +
  p.runs +
  ' runs in ' +
  overs(p.legal) +
  ' overs.'
const lineups = Object.values(teams).flat()
function matchName(query) {
  const matches = lineups.filter((n) => {
    const name = n.toLowerCase()
    return name === query || name.split(' ').includes(query)
  })
  // e.g. Mitchell could mean Marsh or Starc. Never guess which player.
  return matches.length === 1 ? matches[0] : undefined
}

export function bowlingLeader(balls) {
  const rows = bowling(balls)
  const most = Math.max(0, ...rows.map((p) => p.wickets))
  if (!most) return 'No wickets have fallen yet.'
  const tied = rows.filter((p) => p.wickets === most)
  if (tied.length === 1) return figures(tied[0])
  return (
    tied.map((p) => p.name).join(', ') +
    ' share the lead with ' +
    most +
    ' wicket' +
    (most === 1 ? '' : 's') +
    ' each.'
  )
}
function playerAnswer(q, balls) {
  const bat =
    q.match(
      /^how many runs (?:has|did) (.+?) (?:score|scored|make|made|get)$/,
    ) ??
    q.match(
      /^(?:runs (?:for|by)|batting (?:stats|figures) (?:for|of)) (.+)$/,
    ) ??
    q.match(/^(.+?)(?:'s)? (?:runs|batting figures)$/)
  const bowl =
    q.match(/^how many wickets (?:has|did) (.+?) (?:take|taken|get|got)$/) ??
    q.match(
      /^(?:wickets (?:for|by)|bowling (?:stats|figures) (?:for|of)) (.+)$/,
    ) ??
    q.match(/^(.+?)(?:'s)? (?:wickets|bowling figures)$/)
  if (!bat && !bowl) return
  const name = matchName((bat ?? bowl)[1])
  if (!name) return refusal
  if (bowl) {
    const p = bowling(balls).find((p) => p.name === name)
    return p ? figures(p) : refusal
  }
  const p =
    batting(balls).find((p) => p.name === name) ??
    crease(balls).find((p) => p.name === name)
  return p
    ? p.name + ' has ' + p.runs + ' runs off ' + p.balls + ' balls.'
    : refusal
}
function overAnswer(q, innings) {
  const last =
    /^(?:how many runs|runs)(?: were scored| scored| were made)? (?:in|from|off) (?:the )?(?:previous|last)(?: completed)? over$/.test(
      q,
    )
  const number = q.match(
    /^(?:how many runs|runs)(?: were scored| scored| were made)? (?:in|from|off) (?:the )?(?:over (\d+)|(\d+)(?:st|nd|rd|th)? over)$/,
  )
  if (!last && !number) return
  const over = last
    ? innings.findLast((b) => b.overEnd || b.ended)
    : innings.findLast((b) => b.over === Number(number[1] ?? number[2]))
  if (!over) return refusal
  return (
    over.team +
    ' ' +
    (over.overEnd || over.ended ? 'scored ' : 'have scored ') +
    over.overRuns +
    ' runs in over ' +
    over.over +
    (over.overEnd || over.ended ? '.' : ' so far.')
  )
}

function recentFacts(q, balls, innings) {
  const b = innings.at(-1)
  if (/^who (?:hit|struck) the last (?:6|six)$/.test(q)) {
    const six = balls.findLast((x) => x.outcome === '6')
    return six
      ? six.batter +
          ' hit the last six in over ' +
          six.over +
          ' for ' +
          six.team +
          '.'
      : 'No sixes yet in this match.'
  }
  if (
    /^who (?:took the last wicket|got out last|was (?:the )?last (?:out|dismissed))$/.test(
      q,
    )
  ) {
    const w = balls.findLast((x) => x.outcome === 'W')
    return w
      ? w.bowler +
          ' took the last wicket. ' +
          w.batter +
          ' was out at ' +
          w.team +
          ' ' +
          w.runs +
          '/' +
          w.wickets +
          '.'
      : 'No wickets have fallen yet.'
  }
  const leaders = q.match(
    /^who (?:has )?(?:hit|scored) (?:the )?most (sixes|fours|4s|6s)$/,
  )
  if (leaders) {
    const field = ['fours', '4s'].includes(leaders[1]) ? 'fours' : 'sixes'
    const players = batting(balls)
    const count = Math.max(...players.map((x) => x[field]))
    if (!count) return 'No ' + field + ' yet in this match.'
    const names = players.filter((x) => x[field] === count).map((x) => x.name)
    return (
      names.join(', ') +
      ' — ' +
      count +
      ' ' +
      (count === 1 ? (field === 'fours' ? 'four' : 'six') : field) +
      (names.length > 1 ? ' each' : '') +
      ' in this match.'
    )
  }
  if (
    /^(?:how many runs|runs)(?: were scored| scored)? (?:in|from|off) (?:this|the current) over$/.test(
      q,
    )
  )
    return (
      b.team +
      ' ' +
      b.overRuns +
      (b.overRuns === 1 ? ' run in over ' : ' runs in over ') +
      b.over +
      (b.overEnd || b.ended ? '.' : ' so far.')
    )
  if (
    /^(?:how many runs|runs)(?: were scored| scored)? (?:in|from|off) (?:the )?last (?:3|three) (?:completed )?overs$/.test(
      q,
    )
  ) {
    const overs = innings.filter((x) => x.overEnd).slice(-3)
    if (overs.length < 3)
      return 'Fewer than three overs have been completed in this innings.'
    return (
      b.team +
      ' scored ' +
      overs.reduce((sum, x) => sum + x.overRuns, 0) +
      ' runs in the last three completed overs (' +
      overs.map((x) => x.overRuns).join(' + ') +
      ').'
    )
  }
  if (/^(?:how many )?runs (?:are )?(?:needed|required)(?: to win)?$/.test(q)) {
    const equation = chase(b)
    return equation
      ? b.team +
          ' need ' +
          equation.runs +
          (equation.runs === 1 ? ' run off ' : ' runs off ') +
          equation.left +
          (equation.left === 1
            ? ' ball to win. Target '
            : ' balls to win. Target ') +
          b.target +
          '.'
      : refusal
  }
  if (
    /^(?:which bowler has|who has|what is) (?:the )?best economy(?: rate)?$/.test(
      q,
    )
  ) {
    const rows = bowling(balls).filter((x) => x.legal)
    if (!rows.length) return refusal
    const best = Math.min(...rows.map((x) => (x.runs * 6) / x.legal))
    const names = rows
      .filter((x) => (x.runs * 6) / x.legal === best)
      .map((x) => x.name)
    return (
      names.join(', ') +
      ' — best economy in this match at ' +
      best.toFixed(2) +
      ' runs per over.'
    )
  }
  if (/^(?:(?:what is|what was) (?:the )?)?power ?play score$/.test(q)) {
    const end = innings.findLast((x) => x.over <= 6)
    return end
      ? 'Powerplay' +
          (end.legal < 36 && !end.ended ? ' so far' : '') +
          ' — ' +
          scoreLine(end)
      : refusal
  }
  if (/^(?:how many )?dot balls(?: have been bowled| were bowled)?$/.test(q))
    return (
      balls.filter((x) => x.isLegal && x.added === 0).length +
      ' dot balls in this match, including scoreless wickets.'
    )
  if (
    /^(?:what is|what was) (?:the )?(?:highest|biggest) partnership$/.test(q)
  ) {
    const best = highestStand(balls)
    return (
      'Highest partnership — ' +
      best.team +
      ' added ' +
      best.runs +
      ' runs in ' +
      best.legal +
      ' legal balls.'
    )
  }
  if (
    /^what is (?:the )?(?:current batter|striker)['’]s strike rate$/.test(q)
  ) {
    const striker = crease(innings)[0]
    if (!striker) return refusal
    if (!striker.balls) return striker.name + ' has yet to face a ball.'
    return (
      striker.name +
      ' has a strike rate of ' +
      ((100 * striker.runs) / striker.balls).toFixed(2) +
      ' (' +
      striker.runs +
      ' off ' +
      striker.balls +
      ').'
    )
  }
  if (/^(?:who is|which teams are) playing(?: in this match)?$/.test(q))
    return (
      'India vs Australia. ' +
      (b.ended ? 'The innings has ended.' : b.team + ' are batting.')
    )
  if (/^(?:give me|show me) (?:the )?(?:live|current) (?:total|score)$/.test(q))
    return scoreLine(b)
}
// Only accept complete question patterns here. An unscoped over means this innings.
export function lookup(input, balls) {
  const q = input
    .replace(/^(?:please |can you tell me |could you tell me |tell me )/, '')
    .replace(
      / (?:so far|today|right now|now|currently|at the moment|in this match|please)$/,
      '',
    )
  const b = balls.at(-1)
  const innings = balls.filter((x) => x.innings === b.innings)
  if (
    /^(?:who (?:is |is currently |currently )?bowling|who is (?:the )?(?:current )?bowler|current bowler|how many wickets (?:has|did) (?:the )?current bowler (?:taken|take)|(?:the )?current bowler(?:'s)? (?:figures|wickets))$/.test(
      q,
    )
  ) {
    if (b.ended) return 'The innings has ended. No one is bowling right now.'
    // At a change of ends we only know who completed the recorded over.
    const current = bowling(innings).find((x) => x.name === b.bowler)
    return (
      (b.overEnd
        ? b.bowler + ' bowled the last over. '
        : b.bowler + ' is bowling. ') + figures(current)
    )
  }
  if (
    /^(?:who (?:has |has taken |took |has got )?(?:the )?most wickets|who is (?:the )?(?:top|leading|highest) wicket[ -]?taker|(?:top|leading) wicket[ -]?taker)$/.test(
      q,
    )
  )
    return bowlingLeader(balls)
  if (
    /^(?:how many )?(?:extras|wides|no[ -]?balls)(?: (?:have been bowled|were bowled|in this innings|are there))?$/.test(
      q,
    )
  ) {
    const w = innings.filter((x) => x.outcome === 'Wd').length,
      nb = innings.filter((x) => x.outcome === 'Nb').length
    return (
      b.team +
      ' extras — ' +
      (w + nb) +
      '. Wides — ' +
      w +
      '. No-balls — ' +
      nb +
      '.'
    )
  }
  if (/^(?:what is (?:the )?)?(?:current )?partnership$/.test(q)) {
    const p = partnership(balls)
    return p
      ? 'The current pair have added ' +
          p.runs +
          ' runs in ' +
          p.balls +
          ' legal balls.'
      : refusal
  }
  const side =
    q.match(
      /^(?:what (?:is|was) )?(?:the )?(india|ind|australia|aus|first innings|second innings|1st innings|2nd innings)(?:'s)? (?:score|total)$/,
    ) ??
    q.match(
      /^(?:what (?:is|was) )?(?:the )?(?:score|total) (?:of|for|in) (?:the )?(india|ind|australia|aus|first innings|second innings|1st innings|2nd innings)$/,
    ) ??
    q.match(
      /^how many runs (?:did|has|have) (india|ind|australia|aus) (?:score|scored|make|made)$/,
    )
  if (side) {
    const n = /^(ind|first|1st)/.test(side[1]) ? 1 : 2
    const end = balls.findLast((x) => x.innings === n)
    return end ? scoreLine(end) : refusal
  }
  return (
    recentFacts(q, balls, innings) ??
    overAnswer(q, innings) ??
    playerAnswer(q, balls)
  )
}
