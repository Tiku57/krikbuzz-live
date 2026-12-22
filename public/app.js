import { reconcileCommentary, addMissed, newRecap } from './stats.js'
import { nextPick } from './cricket.js'
import {
  $,
  icon,
  escapeText,
  hero,
  feed,
  chat,
  prediction,
  ranks,
  samePick,
  lineText,
  readingHistory,
  dashboard,
  showRecap,
  suggestions,
} from './render.js'
const all = (selector) => document.querySelectorAll(selector)
const dialog = document.querySelector('dialog')
const api = '/api/matches/demo/'
let state,
  token = localStorage.getItem('token'),
  ws,
  retry,
  toastTimer
let selected = '',
  view = 'commentary',
  filter = 'all',
  count = 18,
  connected = false,
  backoff = 600,
  received = 0
const latest = () => state.balls.at(-1)
for (const el of all('[data-i]')) el.outerHTML = icon(el.dataset.i)
let replay, recap
function toast(text) {
  $('toast').textContent = text
  $('toast').hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => ($('toast').hidden = true), 4000)
}
function modal(title, html) {
  $('modalTitle').textContent = title
  $('modalBody').innerHTML = html
  if (!dialog.open) dialog.showModal()
}
async function request(route, body) {
  const r = await fetch(route.startsWith('/') ? route : api + route, {
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    method: body ? 'POST' : 'GET',
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(9500),
  })
  const value = await r.json()
  if (!r.ok) {
    if (r.status === 401 && token) {
      localStorage.removeItem('token')
      token = null
      state.user = null
      account()
    }
    if (route === 'chat' && r.status === 503)
      throw Error(
        'Moderation temporarily unavailable. Your message was not sent. Retry shortly.',
      )
    throw Error(value.error)
  }
  return value
}
function status(ok, message) {
  connected = ok

  const compact = matchMedia('(max-width: 420px)').matches
  const label = ok
    ? 'Live'
    : navigator.onLine
      ? compact
        ? 'Syncing'
        : message
      : 'Offline'
  if ($('status').textContent !== label) $('status').textContent = label
  $('status').classList.toggle('ok', ok)
  $('live').textContent = ok ? 'LIVE' : navigator.onLine ? 'SYNCING' : 'OFFLINE'
  $('live').classList.toggle('off', !ok)
  $('notice').hidden = ok
  if (!ok)
    $('saved').textContent = state
      ? 'Saved score · #' +
        latest().seq +
        ' · ' +
        new Date(latest().time).toLocaleTimeString()
      : 'Waiting for match data…'
}
function account() {
  const name = state.user?.name.split(' ')[0]
  $('account').textContent =
    name?.length > 10 ? name.slice(0, 9) + '…' : name || 'Sign in'
  if (!$('chatStatus').classList.contains('error'))
    $('chatStatus').textContent = state.user ? '' : 'Sign in to join chat'
}
function selectTab(button) {
  for (const el of button.parentElement.querySelectorAll('[role=tab]')) {
    el.tabIndex = button === el ? 0 : -1
    el.setAttribute('aria-selected', button === el)
    el.classList.toggle('active', button === el)
  }
}
for (const group of all('[role=tablist]'))
  group.addEventListener('keydown', (event) => {
    const tabs = [...group.querySelectorAll('[role=tab]')]
    const i = tabs.indexOf(event.target)
    const dest = {
      ArrowLeft: (i + tabs.length - 1) % tabs.length,
      ArrowRight: (i + 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[event.key]
    if (i < 0 || dest === undefined) return
    event.preventDefault()
    tabs[dest].click()
    tabs[dest].focus()
  })
// The sticky header hides the score before the entire hero has left the viewport.
const header = document.querySelector('header')
let scoreObserver
new ResizeObserver(() => {
  scoreObserver?.disconnect()
  scoreObserver = new IntersectionObserver(
    ([entry]) => {
      $('miniScore').hidden =
        entry.isIntersecting || entry.boundingClientRect.top > 0
    },
    { rootMargin: '-' + header.offsetHeight + 'px 0px 0px' },
  )
  scoreObserver.observe(document.querySelector('#hero .score'))
}).observe(header)
function updateLatest() {
  $('latest').hidden = view !== 'commentary' || !readingHistory()
}
const matchPanel = $('matchPanel')
matchPanel.addEventListener('scroll', updateLatest, { passive: true })
window.addEventListener('scroll', updateLatest, { passive: true })
window.addEventListener('resize', updateLatest)
function resetFeedPosition() {
  $('latest').hidden = true
  if (dashboard.matches) matchPanel.scrollTop = 0
  else if ($('feed').getBoundingClientRect().top < header.offsetHeight)
    $('feed').scrollIntoView({ block: 'start' })
}

function leaderboard() {
  $('leaders').innerHTML = ranks(state.leaderboard.slice(0, 5), state.user?.id)
  if (dialog.open && $('modalTitle').textContent === 'Leaderboard') showRanks()
}
function showRanks() {
  modal(
    'Leaderboard',
    '<p>All demo games · Top 100 fans</p>' +
      ranks(state.leaderboard, state.user?.id),
  )
}
function draw(arrived = false) {
  hero(state.balls, arrived)
  suggestions(latest())
  feed(state, view, count, filter, arrived)
  prediction(state, selected)
  saveSnapshot()
}
function saveSnapshot() {
  // The offline cache deliberately excludes chat, picks, tokens and user details.
  try {
    localStorage.setItem(
      'snapshot',
      JSON.stringify({ balls: state.balls, summaries: state.summaries }),
    )
  } catch {}
}
function updateLine(b) {
  const line = document.querySelector('[data-seq="' + b.seq + '"] p')
  if (line) line.innerHTML = lineText(b)
}
async function refreshExtras() {
  const fresh = await request('state')
  const changed = reconcileCommentary(state.balls, fresh.balls)
  changed.forEach(updateLine)
  if (changed.length) saveSnapshot()
  if (fresh.balls.at(-1).seq < latest().seq) return
  const previousSummary = state.summaries[0]
  for (const key of [
    'ai',
    'user',
    'messages',
    'picks',
    'leaderboard',
    'summaries',
    'vapid',
  ])
    state[key] = fresh[key]
  $('privacy').hidden = !state.ai
  account()
  chat(state.messages, state.user?.id)
  leaderboard()
  const summary = state.summaries[0]
  if (
    summary?.game !== previousSummary?.game ||
    summary?.innings !== previousSummary?.innings
  )
    draw()
  else prediction(state, selected)
}
async function start() {
  clearTimeout(retry)
  try {
    if (!navigator.onLine) throw Error('Offline')
    state = await request('state')
    replay = recap = null
    $('recap').hidden = true
    $('privacy').hidden = !state.ai
    account()
    chat(state.messages, state.user?.id)
    leaderboard()
    draw()
    connect()
  } catch {
    if (!state && localStorage.snapshot) {
      state = {
        ...JSON.parse(localStorage.snapshot),
        picks: [],
        messages: [],
        leaderboard: [],
        user: null,
      }
      draw()
    }
    status(false, navigator.onLine ? 'Retrying' : 'Offline')
    retry = setTimeout(start, 2800)
  }
}
// A proxy can hide WebSocket close codes. Check whether this is the same
// stream on reconnect. Never skip ahead on an ordinary network interruption.
async function reconnect() {
  clearTimeout(retry)
  if (!state) return start()
  if (!navigator.onLine) return status(false, 'Offline')
  const old = ws
  try {
    const fresh = await request('state')
    if (ws !== old || connected) return
    const cursor = latest()
    const overlap = fresh.balls.find((b) => b.seq === cursor.seq)
    if (
      fresh.balls.at(-1).seq < cursor.seq ||
      (overlap && overlap.time !== cursor.time)
    ) {
      selected = ''
      toast('The demo restarted. Loading the new score.')
      return start()
    }
  } catch {
    /* The socket can still recover if a snapshot request fails. */
  }
  if (ws === old && !connected) connect()
}
function connect() {
  clearTimeout(retry)
  if (ws) {
    ws.onclose = null
    ws.close()
  }
  connected = false
  const url = new URL('/ws', location.href)
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
  url.searchParams.set('matchId', 'demo')
  url.searchParams.set('since', latest().seq)
  const socket = new WebSocket(url)
  ws = socket
  const handshake = setTimeout(() => {
    if (socket === ws && !connected) socket.close()
  }, 12000)
  replay ??= newRecap(latest())
  socket.onmessage = (e) => {
    if (socket !== ws) return
    clearTimeout(handshake)
    received = Date.now()
    const event = JSON.parse(e.data)
    if (event.type === 'ready') {
      backoff = 600
      status(true, 'Connected')
      draw()
      if (replay?.count) {
        recap = replay
        showRecap(recap)
      }
      replay = null
      refreshExtras().catch(() => {})
    }
    if (event.type === 'ball') {
      if (event.seq <= latest().seq) return
      if (event.seq !== latest().seq + 1) {
        socket.close()
        return
      }
      if (!connected) {
        replay ??= newRecap(latest())
        addMissed(replay, event, state.picks)
      }
      if (!samePick(nextPick(latest()), nextPick(event))) selected = ''
      if (event.game !== latest().game) {
        state.balls = []
        count = 18
        state.picks = state.picks.filter((p) => p.game === event.game)
      }
      state.balls.push(event)
      if (connected) {
        draw(true)
        if (event.outcome === 'W' && localStorage.alerts === 'local') {
          const body =
            event.batter +
            ' out! ' +
            event.team +
            ' ' +
            event.runs +
            '/' +
            event.wickets
          toast(body)
          if (document.hidden && window.Notification?.permission === 'granted')
            navigator.serviceWorker.ready.then((r) =>
              r.showNotification('Wicket!', { body, icon: '/mark.svg' }),
            )
        }
      }
    }
    if (event.type === 'commentary') {
      const b = state.balls.find((x) => x.seq === event.seq)
      if (b) {
        b.commentary = event.commentary
        b.ai = true
        updateLine(b)
      }
    }
    if (event.type === 'leaderboard') {
      state.leaderboard = event.leaderboard
      leaderboard()
      if (state.user) refreshExtras().catch(() => {})
    }
    if (event.type === 'summary') {
      state.summaries = [
        event,
        ...state.summaries.filter(
          (s) => s.game !== event.game || s.innings !== event.innings,
        ),
      ].slice(0, 2)
      draw()
      toast('Innings complete · Highlights in Scorecard')
    }
    if (event.type === 'chat') {
      if (state.messages.some((m) => m.id === event.id)) return
      state.messages.push(event)
      state.messages = state.messages.slice(-60)
      chat(state.messages, state.user?.id, true)
      const unread =
        !(
          $('chat').getClientRects().length &&
          $('chat').getBoundingClientRect().top < innerHeight
        ) && event.userId !== state.user?.id
      $('unread').hidden = $('mobileUnread').hidden = !unread
    }
  }
  socket.onclose = (e) => {
    clearTimeout(handshake)
    if (e.code === 4001) {
      status(false, 'Resyncing')
      retry = setTimeout(start, 500)
      return
    }
    status(false, 'Reconnecting')
    retry = setTimeout(reconnect, backoff + Math.random() * 250)
    backoff = Math.min(8000, backoff * 2)
  }
}
window.addEventListener('online', reconnect)
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !state) return
  if (!connected || Date.now() - received > 10000) {
    status(false, 'Reconnecting')
    reconnect()
  }
})
window.addEventListener('offline', () => {
  status(false, 'Offline')
  ws?.close()
})
setInterval(() => {
  if (connected && Date.now() - received > 10000) {
    status(false, 'Reconnecting')
    reconnect()
  }
}, 3000)
function auth(signup = false) {
  if (state?.user) {
    modal(
      state.user.name,
      '<p>' +
        escapeText(state.user.email) +
        '</p>' +
        (state.user.role === 'admin'
          ? '<button class="primary" data-action="simulate">Simulate next ball</button><p id="adminStatus" role="status"></p>'
          : '') +
        '<button class="primary" data-action="logout">Sign out</button>',
    )
    return
  }
  modal(
    signup ? 'Create account' : 'Sign in',
    `
 <p>Predict the next over and join fan chat.</p>
 <form id="authform">
 ${signup ? '<label>Name<input required maxlength="32" name="name" autocomplete="name"></label>' : ''}
 <label>Email<input name="email" required type="email" autocomplete="email"></label>
 <label>Password<input name="password" required minlength="8" maxlength="128" type="password" placeholder="At least 8 characters" autocomplete="${signup ? 'new' : 'current'}-password"></label>
 <p class="error" role="alert"></p>
 <button class="primary">${signup ? 'Create account' : 'Sign in'}</button></form>
 <button class="link" data-action="${signup ? 'account' : 'signup'}">${signup ? 'Already a fan? Sign in' : 'New here? Create account'}</button><button class="link" data-action="guest">Try as a demo fan</button>`,
  )
  $('authform').querySelector('input').focus()
  $('authform').onsubmit = async (e) => {
    e.preventDefault()
    const form = e.currentTarget
    form.querySelector('button').disabled = true
    try {
      const data = await request(
        '/api/auth/' + (signup ? 'signup' : 'login'),
        Object.fromEntries(new FormData(form)),
      )
      token = data.token
      localStorage.setItem('token', token)
      state.user = data.user
      dialog.close()
      account()
      await refreshExtras()
      toast('Signed in as ' + data.user.name)
    } catch (err) {
      form.querySelector('.error').textContent = err.message
    } finally {
      form.querySelector('button').disabled = false
    }
  }
}
function social(tab) {
  $('ask').hidden = tab !== 'ask'
  $('chat').hidden = tab !== 'chat'
  selectTab($('tab-' + tab))
  if (
    matchMedia('(max-width:820px)').matches &&
    ['ask', 'chat'].includes(document.body.dataset.section)
  ) {
    document.body.dataset.section = tab
    activeMobile(tab)
  }
  if (tab === 'ask') showLastAnswer()
  if (tab === 'chat') {
    $('unread').hidden = $('mobileUnread').hidden = true
    chat(state.messages, state.user?.id)
  }
}
async function lock() {
  if (!selected) return toast('Choose a runs bucket first.')
  if (!state.user) return auth()
  const pick = { ...nextPick(latest()), bucket: selected }
  const result = await request('predictions', pick)
  state.picks.push(result)
  prediction(state, selected)
  toast('Prediction locked for over ' + pick.over)
}
const answers = $('answers')
const reducedMotion = matchMedia('(prefers-reduced-motion:reduce)')
// Reflowing a multi-line answer can move the last line below the fold.
new ResizeObserver(() => showLastAnswer()).observe(answers)
function showLastAnswer(smooth = false) {
  answers.scrollTo({
    top: answers.scrollHeight,
    behavior: smooth && !reducedMotion.matches ? 'smooth' : 'instant',
  })
}
answers.addEventListener('scroll', () => {
  answers.classList.toggle('scrolled', answers.scrollTop > 10)
})
$('askform').onsubmit = async (e) => {
  e.preventDefault()
  const text = $('question').value.trim()
  if (!text) return
  if (answers.hidden) {
    $('intro').hidden = true
    answers.hidden = false
    suggestions(latest())
  }
  $('question').value = ''
  const p = document.createElement('p')
  answers.append(p)
  p.innerHTML =
    '<b>' +
    escapeText(text) +
    '</b><span class="pending">Checking recorded balls…</span>'
  showLastAnswer(true)
  try {
    const result = await request('ask', { question: text })
    p.innerHTML =
      '<b>' +
      escapeText(text) +
      '</b><span>' +
      escapeText(result.answer) +
      ' <small>Through #' +
      result.seq +
      '</small></span>'
  } catch {
    p.textContent = 'Unable to check this question. Try again when connected.'
  }
  showLastAnswer(true)
}
function chatHint(error = '') {
  $('chatStatus').textContent =
    error || (state?.user ? '' : 'Sign in to join chat')
  $('chatStatus').classList.toggle('error', !!error)
  $('counter').hidden = $('text').value.length < 230
  $('counter').textContent = $('text').value.length + '/280'
}
$('text').addEventListener('input', () => chatHint())
$('chatform').onsubmit = async (e) => {
  e.preventDefault()
  if (!state?.user) return auth()
  const text = $('text').value
  const button = $('chatform').querySelector('button')
  if (button.disabled) return
  button.disabled = true
  $('chatStatus').textContent = 'Sending…'
  try {
    await request('chat', { text })
    if ($('text').value === text) $('text').value = ''
    chatHint()
  } catch (err) {
    chatHint(err.message)
  } finally {
    button.disabled = false
  }
}
let listening
function voice() {
  if (listening) {
    const previous = listening
    listening = null
    previous.abort()
    micState(false)
    return
  }
  const Recognizer = window.SpeechRecognition || window.webkitSpeechRecognition
  if (!Recognizer)
    return toast('Voice input unavailable here. Type your question instead.')
  const mic = new Recognizer()
  mic.lang = 'en-IN'
  mic.onresult = (e) => {
    if (listening !== mic) return
    $('question').value = e.results[0][0].transcript
    $('askform').requestSubmit()
  }
  mic.onerror = () => {
    if (listening === mic) toast('Check microphone access or type a question.')
  }
  mic.onend = () => {
    if (listening === mic) {
      listening = null
      micState(false)
    }
  }
  mic.start()
  listening = mic
  micState(true)
}
function micState(on) {
  $('listening').hidden = !on
  const btn = document.querySelector('[data-action="voice"]')
  btn.setAttribute('aria-pressed', on)
  btn.setAttribute('aria-label', on ? 'Cancel voice input' : 'Ask by voice')
}
function activeMobile(action) {
  for (const btn of all('#mobile button')) {
    const active = btn.dataset.action === action
    btn.classList.toggle('active', active)
    if (active) btn.setAttribute('aria-current', 'page')
    else btn.removeAttribute('aria-current')
  }
}
async function alerts() {
  const enabled = localStorage.alerts
  modal(
    'Wicket alerts',
    '<p>' +
      (enabled
        ? 'Alerts are on.'
        : state.vapid
          ? 'Enable push notifications when a wicket falls. Sign in for background delivery.'
          : 'Get a notification for every wicket while this match is open.') +
      '</p><button class="primary" data-action="toggle">' +
      (enabled ? 'Turn off alerts' : 'Enable alerts') +
      '</button>',
  )
}
async function toggle() {
  dialog.close()
  if (localStorage.alerts) {
    if (localStorage.alerts === 'push') {
      const sub = await (
        await navigator.serviceWorker.ready
      ).pushManager.getSubscription()
      if (sub) {
        await sub.unsubscribe()
        if (state.user) await request('push', { ...sub.toJSON(), remove: true })
      }
    }
    localStorage.removeItem('alerts')
  } else {
    if (window.Notification && Notification.permission === 'default')
      await Notification.requestPermission()
    if (
      state.user &&
      state.vapid &&
      window.PushManager &&
      Notification.permission === 'granted'
    ) {
      const reg = await navigator.serviceWorker.ready
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: state.vapid,
      })
      await request('push', sub.toJSON())
      localStorage.alerts = 'push'
    } else {
      localStorage.alerts = 'local'
      toast('Wicket alerts enabled for this open tab.')
    }
  }
  bell()
}
function bell() {
  $('alerts').innerHTML = icon(localStorage.alerts ? 'bell-ring' : 'bell')
  $('alerts').classList.toggle('active', !!localStorage.alerts)
}
document.addEventListener('click', async (e) => {
  const el = e.target.closest('button')
  if (!el) return
  const { action, bucket, view: tab, social: panel } = el.dataset
  try {
    if (action === 'close') return dialog.close()
    if (action === 'retry') return reconnect()
    if (!state) return toast('Waiting for the scoreboard…')
    if (action === 'dismissRecap' || action === 'missed') {
      $('recap').hidden = true
      const missed = recap
      recap = null
      if (action === 'dismissRecap' || !missed) return
      const first = missed.recent[0]
      if (
        first.game !== latest().game ||
        missed.before.game !== latest().game
      ) {
        // Previous games are no longer in the active feed.
        modal(
          'Missed deliveries',
          (missed.count > missed.recent.length
            ? '<p>Most recent 250 deliveries</p>'
            : '') +
            missed.recent
              .map(
                (b) =>
                  '<p>#' +
                  b.seq +
                  ' · ' +
                  b.team +
                  ' ' +
                  b.runs +
                  '/' +
                  b.wickets +
                  ' · ' +
                  lineText(b) +
                  '</p>',
              )
              .join(''),
        )
        return
      }
      document.body.dataset.section = 'home'
      activeMobile('home')
      view = 'commentary'
      filter = 'all'
      selectTab($('tab-commentary'))
      count = Math.max(count, latest().seq - first.seq + 1)
      feed(state, view, count, filter)
      for (const btn of all('[data-filter]'))
        btn.setAttribute('aria-pressed', btn.dataset.filter === 'all')
      const row = document.querySelector('[data-seq="' + first.seq + '"]')
      if (row) {
        row.tabIndex = -1
        row.focus({ preventScroll: true })
        row.scrollIntoView({
          block: 'center',
          behavior: reducedMotion.matches ? 'instant' : 'smooth',
        })
      }
      return
    }
    if (action === 'latest') {
      const behavior = reducedMotion.matches ? 'instant' : 'smooth'
      if (dashboard.matches) {
        matchPanel.focus({ preventScroll: true })
        matchPanel.scrollTo({ top: 0, behavior })
      } else {
        $('feedContent').focus({ preventScroll: true })
        $('feedContent').scrollIntoView({ block: 'start', behavior })
      }
    }
    if (tab) {
      resetFeedPosition()
      view = tab
      selectTab(el)
      feed(state, view, count, filter)
    }
    if (el.dataset.filter) {
      resetFeedPosition()
      filter = el.dataset.filter
      count = 18
      for (const item of all('[data-filter]'))
        item.setAttribute('aria-pressed', item === el)
      feed(state, view, count, filter)
    }
    if (action === 'simulate' && state.user?.role === 'admin') {
      el.disabled = true
      try {
        const b = await request('simulate', {})
        if ($('adminStatus'))
          $('adminStatus').textContent = 'Delivery #' + b.seq + ' recorded.'
      } finally {
        el.disabled = false
      }
    }
    if (bucket) {
      selected = bucket
      prediction(state, selected)
    }
    if (panel) social(panel)
    if (el.closest('#suggestions')) {
      $('question').value = el.title || el.textContent.trim()
      $('askform').requestSubmit()
    }
    if (['home', 'predict', 'chat', 'ask'].includes(action)) {
      document.body.dataset.section = action
      if (['chat', 'ask'].includes(action)) social(action)
      activeMobile(action)
      if (dashboard.matches) resetFeedPosition()
      else window.scrollTo(0, 0)
    }
    if (action === 'guest') {
      const id = crypto.randomUUID()
      const guest = await request('/api/auth/signup', {
        name: 'Fan ' + id.slice(0, 5),
        email: id + '@demo.invalid',
        password: crypto.randomUUID(),
      })
      token = guest.token
      localStorage.setItem('token', token)
      state.user = guest.user
      dialog.close()
      account()
      chatHint()
      toast('Demo account ready · ' + guest.user.name)
    }
    if (action === 'lock') await lock()
    if (action === 'more') {
      count = all('#feedContent [data-seq]').length + 24
      feed(state, view, count, filter)
    }
    if (action === 'account' || action === 'signup') auth(action === 'signup')
    if (action === 'logout') {
      await request('/api/auth/logout', {})
      localStorage.removeItem('token')
      token = null
      state.user = null
      state.picks = []
      account()
      chatHint()
      chat(state.messages)
      leaderboard()
      prediction(state, selected)
      dialog.close()
    }
    if (action === 'rules')
      modal(
        'How predictions work',
        '<p>Pick the runs in the next over before the first delivery. Wides and no-balls count toward the total and close voting too.</p><p>Earn 10 points for the right bucket, 3 for a neighbouring bucket, or 0 otherwise. Each fan gets one pick per over.</p>',
      )
    if (action === 'board') showRanks()
    if (action === 'voice') voice()
    if (action === 'alerts') alerts()
    if (action === 'toggle') await toggle()
  } catch (err) {
    if (dialog.open) {
      let p = dialog.querySelector('.error')
      if (!p) {
        p = document.createElement('p')
        p.className = 'error'
        $('modalBody').append(p)
      }
      p.textContent = err.message
    } else toast(err.message)
  }
})
activeMobile('home')
bell()
if ('serviceWorker' in navigator)
  navigator.serviceWorker
    .register('/sw.js')
    .catch(() => toast('Offline storage unavailable.'))
start()
