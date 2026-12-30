// Run from forge-dev with Node 24. Only the optional exchange writes messages.
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'

const origin = 'http://127.0.0.1:5180'
const deadline = AbortSignal.timeout(
  process.argv.includes('--outage') ? 90000 : 45000,
)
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
        await new Promise((resolve, reject) => {
          deadline.throwIfAborted()
          const expire = () => reject(Error('Chat check timed out'))
          deadline.addEventListener('abort', expire, { once: true })
          wake = () => {
            deadline.removeEventListener('abort', expire)
            resolve()
          }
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
  if (process.argv.includes('--outage')) {
    const task = await room(dev, 'TASK', 'demo-filter')
    const headers = { Authorization: 'Bearer ' + dev }
    const read = (path) =>
      fetch(origin + '/api/' + path, {
        headers,
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
      })
    const demo = (...args) =>
      execFileSync('./demo.sh', args, { stdio: 'inherit' })
    try {
      demo('stop', 'identity')
      assert([503, 504].includes((await read('me')).status))
      const result = await read('tasks/demo-filter')
      assert.equal((await result.json()).task?.taskId, 'demo-filter')
      for (const client of [a, task]) {
        client.send({ type: 'history' })
        const cached = await client.next('history')
        const id = client.history.page.messages[0].id
        assert(cached.page.messages.some((message) => message.id === id))
        assert(
          Object.values(cached.authors).some((author) => author.displayName),
        )
      }
      a.send({ type: 'read', messageId: a.history.page.messages[0].id })
      assert.match((await a.next('error')).message, /read only/i)
      console.log(
        'Tracker read, cached project and task history and write refusal verified',
      )
    } finally {
      demo('up', '-d', '--no-deps', '--wait', 'identity')
    }
    for (let attempt = 0; attempt < 15; attempt++) {
      if ((await read('me')).ok) break
      await new Promise((resolve) => setTimeout(resolve, 500))
    }
    assert((await read('me')).ok)
    a.send({ type: 'typing', active: true })
    // The mentor may still have the earlier typing-stop frame queued.
    while (!(await b.next('typing')).active) {}
    a.send({ type: 'typing', active: false })
    console.log('Identity recovery on existing sockets verified')
  }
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
  for (const ws of sockets) ws.close()
}
