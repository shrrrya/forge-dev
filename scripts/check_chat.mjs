// Run from forge-dev with Node 24. Only the optional exchange writes messages.
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const origin = 'http://127.0.0.1:5180'
const timeout = setTimeout(() => {
  throw Error('Chat check timed out')
}, 45000)
async function login(role) {
  const response = await fetch(origin + '/api/login', {
    method: 'POST',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: role + '@example.com',
      password: readFileSync('.env.demo.' + role, 'utf8').trim(),
    }),
  })
  assert(response.ok, role + ' login failed')
  const { accessToken } = await response.json()
  assert(accessToken)
  return accessToken
}

const sockets = []
function connect(token, kind, target, from = origin) {
  const ws = new WebSocket('ws://127.0.0.1:5180/chat', {
    headers: { Origin: from },
  })
  sockets.push(ws)
  const send = (frame) => ws.send(JSON.stringify(frame))
  const inbox = []
  let wake
  ws.onopen = () => send({ type: 'join', kind, target, token })
  ws.onmessage = (e) => {
    inbox.push(JSON.parse(e.data))
    wake?.()
  }
  ws.onclose = (e) => {
    inbox.push({ type: 'closed', code: e.code })
    wake?.()
  }
  async function next(type) {
    while (true) {
      if (!inbox.length)
        await new Promise((resolve) => {
          wake = resolve
        })
      const frame = inbox.shift()
      if (frame.type === type) return frame
      if (['error', 'closed'].includes(frame.type) || type === 'closed')
        throw Error(
          'Expected ' +
            type +
            ' for ' +
            kind +
            ', received ' +
            frame.type +
            ' ' +
            (frame.code || ''),
        )
    }
  }
  return { send, next, close: () => ws.close() }
}
async function room(token, kind = 'PROJECT', target = 'demo-forge') {
  const client = connect(token, kind, target)
  await client.next('joined')
  client.send({ type: 'history' })
  const history = await client.next('history')
  return { ...client, history }
}

try {
  const dev = await login('developer'),
    mentor = await login('mentor')
  const a = await room(dev),
    b = await room(mentor)
  assert(
    a.history.page.messages.length &&
      Object.values(a.history.authors).some((author) => author.displayName),
  )
  a.send({ type: 'typing', active: true })
  assert.equal((await b.next('typing')).member, 'demo-dev')
  a.send({ type: 'typing', active: false })
  console.log('Project history, author and live typing verified')
  ;(await room(dev, 'TASK', 'demo-filter')).close()
  ;(await room(dev, 'DM', 'demo-mentor')).close()
  for (const denied of [
    connect(dev, 'PROJECT', 'missing-project'),
    connect(dev, 'PROJECT', 'demo-forge', 'http://invalid.example'),
  ])
    assert.equal((await denied.next('closed')).code, 1008)
  console.log('Task, DM, unknown project rejection and origin check verified')
  if (process.argv.includes('--exchange')) {
    const body = 'Chat check ' + crypto.randomUUID()
    a.send({ type: 'send', requestId: crypto.randomUUID(), body })
    assert.equal((await b.next('message')).message.body, body)
    b.send({
      type: 'send',
      requestId: crypto.randomUUID(),
      body: 'Reply to ' + body,
    })
    await a.next('message')
    const reply = (await a.next('message')).message
    assert.equal(reply.body, 'Reply to ' + body)
    a.close()
    assert(
      (await room(dev)).history.page.messages.some((m) => m.id === reply.id),
    )
    console.log('Send, reply and persisted history verified')
  }
} finally {
  clearTimeout(timeout)
  for (const ws of sockets) ws.close()
}
