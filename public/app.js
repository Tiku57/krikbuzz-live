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
  count = 18,
  connected = false,
  backoff = 600,
  received = 0
const latest = () => state.balls.at(-1)
for (const el of all('[data-i]')) el.outerHTML = icon(el.dataset.i)
for (const el of all('#suggestions button'))
  el.innerHTML += icon('arrow-up-right')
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
    throw Error(value.error)
  }
  return value
}
function status(ok, message) {
  connected = ok
  $('status').textContent = message
  $('status').classList.toggle('ok', ok)
  $('live').textContent = ok ? 'LIVE' : navigator.onLine ? 'SYNCING' : 'OFFLINE'
  $('live').classList.toggle('off', !ok)
  $('notice').hidden = ok
  if (!ok)
    $('notice').textContent = state
      ? 'Showing the last saved score. Reconnecting…'
      : 'Waiting for match data. Retrying…'
}
function account() {
  $('account').textContent = state.user?.name.split(' ')[0] || 'Sign in'
}
function leaderboard() {
  $('leaders').innerHTML = ranks(state.leaderboard.slice(0, 5))
  if (dialog.open && $('modalTitle').textContent === 'Leaderboard') showRanks()
}
function showRanks() {
  modal(
    'Leaderboard',
    '<p>All demo games · Top 100 fans</p>' + ranks(state.leaderboard),
  )
}
function draw() {
  hero(state.balls)
  feed(state, view, count)
  prediction(state, selected)
  // The offline cache deliberately excludes chat, picks, tokens and user details.
  try {
    localStorage.setItem(
      'snapshot',
      JSON.stringify({ balls: state.balls, summaries: state.summaries }),
    )
  } catch {}
}
async function refreshExtras() {
  const fresh = await request('state')
  if (fresh.balls.at(-1).seq < latest().seq) return
  for (const key of [
    'user',
    'messages',
    'picks',
    'leaderboard',
    'summaries',
    'vapid',
  ])
    state[key] = fresh[key]
  account()
  chat(state.messages)
  leaderboard()
  prediction(state, selected)
}
async function start() {
  clearTimeout(retry)
  try {
    state = await request('state')
    $('privacy').hidden = !state.ai
    account()
    chat(state.messages)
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
    status(false, 'Offline')
    retry = setTimeout(start, 2800)
  }
}
// A proxy can hide WebSocket close codes. Check whether this is the same
// stream on reconnect. Never skip ahead on an ordinary network interruption.
async function reconnect() {
  clearTimeout(retry)
  if (!state) return start()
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
  let caught = 0
  socket.onmessage = (e) => {
    if (socket !== ws) return
    clearTimeout(handshake)
    received = Date.now()
    const event = JSON.parse(e.data)
    if (event.type === 'ready') {
      backoff = 600
      status(true, 'Connected')
      draw()
      if (caught)
        toast(
          'Caught up · ' +
            caught +
            ' missed ' +
            (caught === 1 ? 'ball' : 'balls'),
        )
      refreshExtras().catch(() => {})
    }
    if (event.type === 'ball') {
      if (event.seq <= latest().seq) return
      if (event.seq !== latest().seq + 1) {
        socket.close()
        return
      }
      if (!samePick(nextPick(latest()), nextPick(event))) selected = ''
      if (event.game !== latest().game) {
        state.balls = []
        count = 18
        state.picks = state.picks.filter((p) => p.game === event.game)
      }
      state.balls.push(event)
      if (connected) {
        draw()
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
      } else caught++
    }
    if (event.type === 'commentary') {
      const b = state.balls.find((x) => x.seq === event.seq)
      if (b) {
        b.commentary = event.commentary
        b.ai = true
        feed(state, view, count)
      }
    }
    if (event.type === 'leaderboard') {
      state.leaderboard = event.leaderboard
      leaderboard()
      if (state.user) refreshExtras().catch(() => {})
    }
    if (event.type === 'summary') {
      state.summaries = [event, ...state.summaries].slice(0, 2)
      feed(state, view, count)
      toast('Innings complete · Highlights in Scorecard')
    }
    if (event.type === 'chat') {
      if (!state.messages.some((m) => m.id === event.id))
        state.messages.push(event)
      state.messages = state.messages.slice(-60)
      chat(state.messages)
      $('unread').hidden = !$('chat').hidden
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
        '</p><button class="primary" data-action="logout">Sign out</button>',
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
  for (const el of all('[data-social]'))
    el.classList.toggle('active', el.dataset.social === tab)
  if (tab === 'chat') {
    $('unread').hidden = true
    chat(state.messages)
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
$('askform').onsubmit = async (e) => {
  e.preventDefault()
  const text = $('question').value.trim()
  if (!text) return
  const box = $('answers')
  $('intro').hidden = true
  box.hidden = false
  $('question').value = ''
  const p = document.createElement('p')
  box.append(p)
  p.innerHTML = '<b>' + escapeText(text) + '</b>Checking recorded balls…'
  box.scrollTop = box.scrollHeight
  try {
    const result = await request('ask', { question: text })
    p.innerHTML =
      '<b>' +
      escapeText(text) +
      '</b>' +
      escapeText(result.answer) +
      ' <small>Through #' +
      result.seq +
      '</small>'
  } catch {
    p.textContent = 'Unable to check this question. Try again when connected.'
  }
  box.scrollTop = box.scrollHeight
}
$('chatform').onsubmit = async (e) => {
  e.preventDefault()
  if (!state?.user) return auth()
  try {
    await request('chat', { text: $('text').value })
    $('text').value = ''
  } catch (err) {
    toast(err.message)
  }
}
function voice() {
  const Recognizer = window.SpeechRecognition || window.webkitSpeechRecognition
  if (!Recognizer)
    return toast(
      'Voice input is unavailable in this browser. Type your question instead.',
    )
  const mic = new Recognizer()
  mic.lang = 'en-IN'
  mic.onresult = (e) => {
    $('question').value = e.results[0][0].transcript
    $('askform').requestSubmit()
  }
  mic.onerror = () =>
    toast('Couldn’t hear you. Check microphone access or type a question.')
  mic.onend = () =>
    document.querySelector('[data-action="voice"]').classList.remove('active')
  mic.start()
  document.querySelector('[data-action="voice"]').classList.add('active')
  toast('Listening…')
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
    if (!state) return toast('Waiting for the scoreboard…')
    if (tab) {
      view = tab
      for (const button of all('[data-view]')) {
        button.classList.toggle('active', button === el)
        button.setAttribute('aria-pressed', button === el)
      }
      feed(state, view, count)
    }
    if (bucket) {
      selected = bucket
      prediction(state, selected)
    }
    if (panel) social(panel)
    if (el.closest('#suggestions')) {
      $('question').value = el.textContent
      $('askform').requestSubmit()
    }
    if (['home', 'predict', 'chat', 'ask'].includes(action)) {
      document.body.dataset.section = action
      if (['chat', 'ask'].includes(action)) social(action)
      for (const btn of all('#mobile button'))
        btn.classList.toggle('active', btn.dataset.action === action)
      window.scrollTo(0, 0)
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
      toast('Demo account ready · ' + guest.user.name)
    }
    if (action === 'lock') await lock()
    if (action === 'more') {
      count += 24
      feed(state, view, count)
    }
    if (action === 'account' || action === 'signup') auth(action === 'signup')
    if (action === 'logout') {
      await request('/api/auth/logout', {})
      localStorage.removeItem('token')
      token = null
      state.user = null
      state.picks = []
      account()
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
bell()
if ('serviceWorker' in navigator)
  navigator.serviceWorker
    .register('/sw.js')
    .catch(() => toast('Offline storage unavailable.'))
start()
