import { crease, partnership, bowling, overs, chase } from './stats.js'
import { batting, nextPick } from './cricket.js'
export const $ = (id) => document.getElementById(id)
export const icon = (name) =>
  '<svg aria-hidden="true"><use href="/icons.svg#' + name + '"/></svg>'
export const escapeText = (text) =>
  String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
export const samePick = (p, b) =>
  p.game === b.game && p.innings === b.innings && p.over === b.over
const eventClass = (b) =>
  ({ 4: 'four', 6: 'six', W: 'out', Wd: 'extra', Nb: 'extra' })[b.outcome] || ''
const chip = (b) => {
  return '<span class="ball ' + eventClass(b) + '">' + b.outcome + '</span>'
}
function renderCrease(innings) {
  const b = innings.at(-1)
  const stand = partnership(innings)
  if (!stand) return '<b>' + b.team + ' innings complete</b>'
  const figures = bowling(innings).find((p) => p.name === b.bowler)
  const playerRows = crease(innings)
    .map(
      (p, i) => `
     <div class="player"><span>${p.name}${i === 0 ? '<b class="strike" aria-label="On strike"> *</b>' : ''}</span>
     <strong>${p.runs} <small>(${p.balls})</small></strong></div>`,
    )
    .join('')
  return `<div class="batting">${playerRows}</div>
    <div class="bowling"><span>${b.overEnd ? 'Last bowler' : 'Bowling'}</span><b>${b.bowler}</b>
    <div title="Overs · Runs · Wickets">${overs(figures.legal)} <small>ov</small> · ${figures.runs} <small>R</small> · ${figures.wickets} <small>W</small></div></div>
    <div class="stand"><span>Partnership</span><strong>${stand.runs} <small>(${stand.balls})</small></strong></div>`
}
function animate(el, cls) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  el.classList.remove(cls)
  void el.offsetWidth
  el.classList.add(cls)
}
function celebrate(b) {
  const label = { 4: 'FOUR', 6: 'SIX', W: 'WICKET' }[b.outcome]
  const moment = label || b.ended || b.overEnd
  if (moment)
    $('moment').textContent = [
      label,
      b.ended ? 'Innings complete' : b.overEnd ? 'Over complete' : '',
      b.team,
      b.runs + ' for ' + b.wickets,
      'after ' + b.overs + ' overs',
    ]
      .filter(Boolean)
      .join(' ')
  if (label) {
    $('flash').textContent = label
    $('flash').className = eventClass(b)
    animate($('flash'), 'show')
  }
  animate($('score'), 'bump')
  const chip = [...$('dots').querySelectorAll('.ball:not(.future)')].at(-1)
  if (chip) animate(chip, 'bump')
}

export function hero(balls, arrived = false) {
  const b = balls.at(-1)
  $('innings').textContent = b.innings === 1 ? '1st innings' : '2nd innings'
  $('team').textContent = b.team
  $('score').textContent = b.runs + '/' + b.wickets
  $('overs').textContent = '(' + b.overs + ' ov)'
  const needed = chase(b)
  const need = b.target - b.runs
  let detail = b.target
    ? 'Need <b>' + need + '</b> off <b>' + (120 - b.legal) + '</b>'
    : ''
  if (b.ended)
    detail = !b.target
      ? 'Target ' + (b.runs + 1)
      : need <= 0
        ? 'Australia win'
        : need === 1
          ? 'Match tied'
          : 'India win'
  $('rates').innerHTML =
    '<span>CRR <b>' +
    b.runRate.toFixed(2) +
    '</b></span>' +
    (needed ? '<span>RRR <b>' + needed.required + '</b></span>' : '') +
    (detail ? '<span>' + detail + '</span>' : '') +
    (b.freeHit && !b.ended ? '<b>Free hit</b>' : '')
  const over = balls.filter((x) => samePick(x, b))
  $('dots').innerHTML =
    over.map(chip).join('') +
    '<span class="ball future"></span>'.repeat(
      6 - over.filter((x) => x.isLegal).length,
    )
  $('crease').innerHTML = renderCrease(
    balls.filter((x) => x.innings === b.innings),
  )
  $('overTotal').textContent =
    b.overRuns + (b.overRuns === 1 ? ' run' : ' runs')
  const context = needed
    ? 'Need ' + needed.runs + ' off ' + needed.left
    : 'CRR ' + b.runRate.toFixed(2)
  $('miniTotal').textContent = b.team + ' ' + b.runs + '/' + b.wickets
  $('miniOvers').textContent = '(' + b.overs + ' ov)'
  $('miniContext').textContent = context
  if (arrived) celebrate(b)
}
function card(balls) {
  const b = balls.at(-1)
  const current = crease(balls)
  const players = batting(balls)
  for (const p of current)
    if (!players.some((x) => x.name === p.name)) players.push(p)
  const stats = players
    .map((p) => {
      const dismissal = balls.find(
        (x) => x.outcome === 'W' && x.batter === p.name,
      )
      const note = dismissal
        ? 'b ' + dismissal.bowler.split(' ').at(-1)
        : 'not out'
      return `<tr class="${p.out ? '' : 'in'}"><td>${p.name}${current[0]?.name === p.name ? ' *' : ''}<small>${note}</small></td><td>${p.runs}</td><td>${p.balls}</td><td>${p.fours}</td><td>${p.sixes}</td><td>${p.balls ? ((100 * p.runs) / p.balls).toFixed(1) : '–'}</td></tr>`
    })
    .join('')
  return `<div class="end"><b>${b.team} · ${b.runs}/${b.wickets} (${b.overs} ov)</b>Extras ${balls.filter((x) => !x.isLegal).length}</div>
    <div class="tableWrap"><table aria-label="${b.team} batting"><thead><tr><th>Batting</th><th>R</th><th>B</th><th>4s</th><th>6s</th><th>SR</th></tr></thead><tbody>${stats}</tbody></table>
    <table aria-label="Bowling against ${b.team}"><thead><tr><th>Bowling</th><th>O</th><th>R</th><th>W</th><th>Econ</th></tr></thead><tbody>
    ${bowling(balls)
      .map(
        (p) =>
          `<tr><td>${p.name}</td><td>${overs(p.legal)}</td><td>${p.runs}</td><td>${p.wickets}</td><td>${p.legal ? ((6 * p.runs) / p.legal).toFixed(2) : '–'}</td></tr>`,
      )
      .join('')}</tbody></table></div>`
}
function overRow(over) {
  const b = over.at(-1)
  return `<div class="end"><b>${b.team} · Over ${b.over}</b><div>${over.map(chip).join('')}</div><b>${b.overRuns} ${b.overRuns === 1 ? 'run' : 'runs'}</b></div>`
}
function chart(groups) {
  const max = Math.max(6, ...groups.map((g) => g.at(-1).overRuns))
  const width = Math.max(320, groups.length * 29 + 10)
  const bars = groups
    .map((group) => {
      const b = group.at(-1)
      const x = ((b.over - 0.5) * width) / groups.length
      const h = Math.max(2, Math.round((b.overRuns * 95) / max))
      const wickets = group.filter((x) => x.outcome === 'W').length
      return `<g><title>Over ${b.over}, ${b.overRuns} runs, ${wickets} wickets</title>
      <rect x="${x - 10}" y="${142 - h}" width="20" height="${h}" rx="4" fill="${b.overEnd || b.ended ? '#987aff' : '#49cffa'}"/>
      <text x="${x}" y="${135 - h}">${b.overRuns}</text>
      ${wickets ? `<circle cx="${x}" cy="${117 - h}" r="4" fill="#ff5478"/>` : ''}
      <text x="${x}" y="163" fill="#bdc8e1">${b.over}</text></g>`
    })
    .join('')
  return `<figure><figcaption><b>${groups[0][0].team} · Runs per over</b><small>Wicket over</small></figcaption>
  <svg class="chart" role="img" aria-label="Runs by over. Delivery details follow." viewBox="0 0 ${width} 170" text-anchor="middle" fill="currentColor" stroke="none">${bars}</svg></figure>`
}
function highlights(summaries, view, game) {
  const panel = $('highlights')
  const s = summaries[0]
  panel.hidden = !s || view === 'overs'
  if (panel.hidden) return
  const key = [s.game, s.innings, view, game].join('-')
  if (panel.dataset.key === key) return
  panel.dataset.key = key
  panel.open = s.game === game
  $('highTitle').textContent =
    (s.innings === 1 ? 'India' : 'Australia') + ' highlights · Game ' + s.game
  $('highList').innerHTML = summaries
    .slice(0, view === 'scorecard' ? 2 : 1)
    .map(
      (entry, i) =>
        (i
          ? '<li class="older">Game ' +
            entry.game +
            ' · Innings ' +
            entry.innings +
            '</li>'
          : '') +
        entry.highlights.map((h) => '<li>' + escapeText(h) + '</li>').join(''),
    )
    .join('')
}
export const dashboard = matchMedia('(min-width:821px) and (min-height:640px)')
export function readingHistory() {
  // Scrolling through expanded highlights has not moved past the latest ball yet.
  if (dashboard.matches)
    return $('matchPanel').scrollTop > $('highlights').offsetHeight + 1
  const rect = $('feedContent').getBoundingClientRect()
  const edge = matchMedia('(min-width:821px)').matches
    ? document.querySelector('header').offsetHeight +
      document.querySelector('#feed .tabs').offsetHeight +
      $('filters').offsetHeight
    : document.querySelector('header').offsetHeight +
      $('miniScore').offsetHeight
  return rect.top < edge - 60 && rect.bottom > edge + 50
}

export function feed(state, view, count, filter = 'all', arrived = false) {
  const { balls, summaries } = state
  const box = $('feedContent')
  // Retain the oldest loaded delivery when the live window grows above a reader.
  const reading = view === 'commentary' && readingHistory()
  const anchor = reading ? box.querySelector('[data-seq]') : null
  const previousTop = anchor?.getBoundingClientRect().top
  const oldest =
    anchor && Number(box.querySelector('[data-seq]:last-of-type')?.dataset.seq)
  const innings = [2, 1]
    .map((i) => balls.filter((b) => b.innings === i))
    .filter((a) => a.length)
  $('matchPanel').setAttribute('aria-labelledby', 'tab-' + view)
  $('filters').hidden = view !== 'commentary'
  $('cursor').textContent = '#' + balls.at(-1).seq
  highlights(summaries, view, balls.at(-1).game)
  let html = ''
  if (view === 'scorecard') html = innings.map(card).join('')
  else if (view === 'overs') {
    for (const group of innings) {
      const groups = Object.values(Object.groupBy(group, (b) => b.over))
      html += chart(groups) + groups.reverse().map(overRow).join('')
    }
  } else {
    const filtered = balls.filter(
      (b) =>
        filter === 'all' ||
        (filter === 'boundary'
          ? ['4', '6'].includes(b.outcome)
          : b.outcome === 'W'),
    )
    const start = oldest ? filtered.findIndex((b) => b.seq === oldest) : -1
    const limit = start < 0 ? count : Math.max(count, filtered.length - start)
    for (const b of filtered.slice(-limit).reverse()) {
      if (filter === 'all' && (b.overEnd || b.ended))
        html += overRow(balls.filter((x) => samePick(x, b)))
      html += `<article data-seq="${b.seq}" class="line ${eventClass(b)} ${arrived && b === balls.at(-1) ? 'arrived' : ''}">
      <time>${b.over - 1}.${b.ball}</time>${chip(b)}<div><strong>${b.bowler} <span>to</span> ${b.batter}</strong><p>${lineText(b)}</p></div></article>`
    }
    if (!filtered.length)
      html =
        '<p class="empty">' +
        icon('activity') +
        ' No ' +
        (filter === 'boundary' ? 'boundaries' : 'wickets') +
        ' yet.</p>'
    if (filtered.length > limit)
      html +=
        '<button class="more" data-action="more">Earlier deliveries ' +
        icon('chevron-down') +
        '</button>'
  }
  const restore = document.activeElement?.dataset.action === 'more'
  box.innerHTML = html
  if (anchor) {
    const same = box.querySelector('[data-seq="' + anchor.dataset.seq + '"]')
    const shift = same ? same.getBoundingClientRect().top - previousTop : 0
    if (Math.abs(shift) >= 1) {
      const scroller = dashboard.matches ? $('matchPanel') : window
      scroller.scrollBy({ top: shift, behavior: 'instant' })
    }
  }
  if (restore)
    document.querySelector('#feedContent .more')?.focus({ preventScroll: true })
}
export const lineText = (b) =>
  escapeText(b.commentary) + (b.ai ? ' <small class="ai">✦ AI</small>' : '')
export function prediction(state, selected) {
  const b = state.balls.at(-1)
  const next = nextPick(b)
  const active = state.picks.find((p) => samePick(p, b) && p.points == null)
  $('activePick').hidden = !active || b.overEnd || b.ended
  if (active)
    $('activePick').textContent =
      'Active pick · Over ' +
      b.over +
      ' · ' +
      active.bucket +
      ' · ' +
      b.overRuns +
      (b.overRuns === 1 ? ' run so far' : ' runs so far')
  const left = b.over * 6 - b.legal
  $('countdown').textContent =
    b.ended || !left
      ? 'Locks on the next delivery'
      : left + ' legal ball' + (left === 1 ? '' : 's') + ' left in this over'
  const pick = state.picks.find((p) => samePick(p, next))
  $('prompt').innerHTML =
    'How many runs in <b>over ' +
    next.over +
    '</b>?' +
    (next.over === 1 ? ' · ' + (next.innings === 2 ? 'AUS' : 'IND') : '')
  for (const el of document.querySelectorAll('[data-bucket]')) {
    const on = el.dataset.bucket === (pick?.bucket || selected)
    el.disabled = !!pick
    el.classList.toggle('selected', on)
    el.setAttribute('aria-pressed', on)
  }
  $('lock').disabled = !!pick
  $('lock').innerHTML = pick
    ? icon('circle-check') + 'Prediction locked'
    : icon('lock-keyhole') + 'Lock prediction'
  const settled = state.picks.filter((p) => Number.isInteger(p.points)).at(-1)
  $('settled').hidden = !settled
  if (settled)
    $('settled').textContent =
      'Over ' +
      settled.over +
      ' · You picked ' +
      settled.bucket +
      ' · +' +
      settled.points +
      ' pts'
}

export function ranks(list, userId) {
  return (
    list
      .map(
        (
          p,
          i,
        ) => `<div class="row ${p.userId === userId ? 'mine' : ''}"><em>${i + 1}</em>
   <strong>${escapeText(p.name)}${p.userId === userId ? ' · You' : ''}</strong>
   <span>${p.points} pts<small>${p.correct}/${p.played} exact</small></span></div>`,
      )
      .join('') ||
    '<p class="empty">' +
      icon('medal') +
      ' Make a prediction to join the standings.</p>'
  )
}
function messageBubble(m, userId, arrived = false) {
  const own = m.userId === userId
  const time = new Date(m.time).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  })
  return `<div class="message ${own ? 'mine' : ''} ${arrived ? 'arrived' : ''}">
    <span aria-hidden="true">${escapeText(Array.from(m.name)[0].toUpperCase())}</span>
    <div><b>${escapeText(m.name)}${own ? ' · You' : ''}</b> <small>${time}</small><p>${escapeText(m.text)}</p></div></div>`
}
export function chat(rows, userId, arrived = false) {
  const box = $('messages')
  const scroll =
    box.scrollHeight - box.scrollTop - box.clientHeight < 40 ||
    !arrived ||
    rows.at(-1)?.userId === userId
  // Append one live message so assistive technology need only announce the addition.
  if (arrived) {
    box.querySelector('.empty')?.remove()
    box.insertAdjacentHTML(
      'beforeend',
      messageBubble(rows.at(-1), userId, true),
    )
    while (box.childElementCount > rows.length) box.firstElementChild.remove()
  } else {
    box.innerHTML =
      rows.map((m) => messageBubble(m, userId)).join('') ||
      '<p class="empty">' +
        icon('messages-square') +
        ' No messages yet. Start the conversation.</p>'
  }
  if (scroll) box.scrollTop = box.scrollHeight
}

export function showRecap(r) {
  const a = r.before,
    b = r.recent.at(-1)
  const score = (x) => x.team + ' ' + x.runs + '/' + x.wickets
  const change =
    a.game === b.game && a.innings === b.innings
      ? ' (' + score(a) + ' → ' + b.runs + '/' + b.wickets + ')'
      : ' · Now ' + score(b)
  $('recapText').textContent =
    'Caught up · ' +
    r.count +
    (r.count === 1 ? ' delivery' : ' deliveries') +
    ' missed · ' +
    r.runs +
    (r.runs === 1 ? ' run' : ' runs') +
    ' · ' +
    r.wickets +
    (r.wickets === 1 ? ' wicket' : ' wickets') +
    change +
    (r.reward ? ' · +' + r.reward + ' pts' : '')
  $('recap').hidden = false
}

export function suggestions(b) {
  const options = [
    ['Top scorer', 'Who is the top scorer?'],
    b.outcome === 'W'
      ? ['Wicket', 'Who took the last wicket?']
      : b.outcome === '6'
        ? ['Last six', 'Who hit the last six?']
        : ['Sixes', 'How many sixes so far?'],
    b.target && !b.ended
      ? ['Chase', 'How many runs are needed to win?']
      : b.ended
        ? ['Fours', 'Who hit the most fours?']
        : ['Bowler', 'Who is bowling right now?'],
  ]
  const compact = !$('answers').hidden
  $('suggestions')
    .querySelectorAll('button')
    .forEach((el, i) => {
      const [short, title] = options[i]
      if (el.title === title && el.dataset.compact === String(compact)) return
      el.dataset.compact = String(compact)
      el.dataset.short = short
      el.title = title
      el.setAttribute('aria-label', title)
      el.innerHTML = compact
        ? short
        : escapeText(title) + icon('arrow-up-right')
    })
}
