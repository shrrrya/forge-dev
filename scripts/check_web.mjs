// Run inside Gateway. Exercise the same origin and proxy as the browser.
import { readFileSync } from 'node:fs'

const origin = 'http://web:8080'
async function request(path, options = {}) {
  const response = await fetch(origin + path, {
    ...options, redirect: 'error', signal: AbortSignal.timeout(15000),
  })
  if (!response.ok) throw new Error(path + ' returned HTTP ' + response.status)
  return response
}
const html = await (await request('/')).text()
const script = html.match(/src="(\/assets\/[^"]+\.js)"/)?.[1]
if (!script || !(await request(script)).headers.get('content-type')?.includes('javascript')) {
  throw new Error('Frontend entry script missing')
}
console.log('Frontend verified')
const password = readFileSync(0, 'utf8').trim()
if (!password) throw new Error('Run ./demo.sh seed first')
const login = await (await request('/api/login', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'developer@example.com', password }),
})).json()
if (!login.accessToken || login.member?.memberId !== 'demo-dev') throw new Error('Unexpected login')
const headers = { Authorization: 'Bearer ' + login.accessToken }
const profile = await (await request('/api/me', { headers })).json()
if (profile.member?.memberId !== 'demo-dev') throw new Error('Unexpected developer profile')
console.log('Developer sign-in verified')
const result = await (await request('/api/tasks?projectId=demo-forge', { headers })).json()
if (!result.tasks?.some(task => task.taskId === 'demo-filter') ||
    result.tasks.some(task => task.projectId !== 'demo-forge')) throw new Error('Check seeded project tasks')
console.log('Forge project tasks verified')
