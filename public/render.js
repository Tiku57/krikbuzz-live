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
const chip = (b) => {
  const cls =
    { 4: 'four', 6: 'six', W: 'out', Wd: 'extra', Nb: 'extra' }[b.outcome] || ''
  return '<span class="ball ' + cls + '">' + b.outcome + '</span>'
}
export function hero(balls) {
  const b = balls.at(-1)
  $('innings').textContent = b.innings === 1 ? '1st innings' : '2nd innings'
  $('team').textContent = b.team
  $('score').textContent = b.runs + '/' + b.wickets
  $('overs').textContent = '(' + b.overs + ' ov)'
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
    (detail ? '<span>' + detail + '</span>' : '') +
    (b.freeHit ? '<b>Free hit</b>' : '')
  const over = balls.filter((x) => samePick(x, b))
  $('dots').innerHTML =
    over.map(chip).join('') +
    '<span class="ball future"></span>'.repeat(
      6 - over.filter((x) => x.isLegal).length,
    )
}
function card(balls) {
  const b = balls.at(-1)
  const players = batting(balls)
  const stats = players
    .map(
      (p) =>
        `<tr><td>${p.name}${p.out ? ' · out' : ''}</td><td>${p.runs}</td><td>${p.balls}</td><td>${p.fours}</td><td>${p.sixes}</td><td>${p.balls ? ((100 * p.runs) / p.balls).toFixed(1) : '–'}</td></tr>`,
    )
    .join('')
  const bowlers = new Map()
  for (const ball of balls) {
    const p = bowlers.get(ball.bowler) || { legal: 0, runs: 0, wickets: 0 }
    p.legal += Number(ball.isLegal)
    p.runs += ball.added
    p.wickets += Number(ball.outcome === 'W')
    bowlers.set(ball.bowler, p)
  }
  return `<div class="end"><b>${b.team} · ${b.runs}/${b.wickets} (${b.overs} ov)</b>Extras ${balls.filter((x) => !x.isLegal).length}</div>
 <table><thead><tr><th>Batting</th><th>R</th><th>B</th><th>4s</th><th>6s</th><th>SR</th></tr></thead><tbody>${stats}</tbody></table>
 <table><thead><tr><th>Bowling</th><th>O</th><th>R</th><th>W</th><th>Econ</th></tr></thead><tbody>
 ${Array.from(bowlers, ([name, p]) => `<tr><td>${name}</td><td>${Math.floor(p.legal / 6)}.${p.legal % 6}</td><td>${p.runs}</td><td>${p.wickets}</td><td>${p.legal ? ((6 * p.runs) / p.legal).toFixed(2) : '–'}</td></tr>`).join('')}</tbody></table>`
}
function overRow(over) {
  const b = over.at(-1)
  return `<div class="end"><b>${b.team} · Over ${b.over}</b><div>${over.map(chip).join('')}</div><b>${b.overRuns} runs</b></div>`
}
export function feed(state, view, count) {
  const { balls, summaries } = state
  const innings = [2, 1]
    .map((i) => balls.filter((b) => b.innings === i))
    .filter((a) => a.length)
  let html = ''
  if (view === 'scorecard') {
    for (const group of innings) html += card(group)
    for (const s of summaries)
      html +=
        '<div class="end"><b>Game ' +
        s.game +
        ' · Innings ' +
        s.innings +
        ' highlights</b></div><ul>' +
        s.highlights.map((h) => '<li>' + escapeText(h) + '</li>').join('') +
        '</ul>'
  } else if (view === 'overs') {
    for (const group of innings)
      html += Object.values(Object.groupBy(group, (b) => b.over))
        .reverse()
        .map(overRow)
        .join('')
  } else {
    for (const b of balls.slice(-count).reverse()) {
      if (b.overEnd || b.ended)
        html += overRow(balls.filter((x) => samePick(x, b)))
      html += `<article class="line"><time>${b.over - 1}.${b.ball}</time>${chip(b)}<div><strong>${b.bowler} to ${b.batter}</strong><p>${escapeText(b.commentary)}${b.ai ? ' <small class="active">✦ AI</small>' : ''}</p></div></article>`
    }
    if (balls.length > count)
      html +=
        '<button class="more" data-action="more">Earlier deliveries ' +
        icon('chevron-down') +
        '</button>'
  }
  $('feedContent').innerHTML = html
}
export function prediction(state, selected) {
  const next = nextPick(state.balls.at(-1))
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
export function ranks(list) {
  return (
    list
      .map(
        (p, i) =>
          '<div class="row"><em>#' +
          (i + 1) +
          '</em><strong>' +
          escapeText(p.name) +
          '</strong><span>' +
          p.points +
          ' pts</span></div>',
      )
      .join('') ||
    '<p class="empty">No scores yet. Make the first prediction.</p>'
  )
}
export function chat(rows) {
  const box = $('messages')
  box.innerHTML =
    rows
      .map(
        (m) =>
          '<p><b>' +
          escapeText(m.name) +
          ' <small>' +
          new Date(m.time).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
          }) +
          '</small></b>' +
          escapeText(m.text) +
          '</p>',
      )
      .join('') ||
    '<p class="empty">No messages yet. Start the conversation.</p>'
  box.scrollTop = box.scrollHeight
}
