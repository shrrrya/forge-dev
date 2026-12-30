// Mounted in the MCP image. Credentials stay in memory for this check.
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
const url = new URL('http://127.0.0.1:8083/mcp')
async function login(role, password) {
  const response = await fetch('http://web:8080/api/login', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: role + '@example.com', password }),
  })
  assert(response.ok)
  const { accessToken } = await response.json()
  assert(accessToken)
  return accessToken
}

async function check(role, password) {
  const access = await login(role, password)
  const request = async (path, body) => {
    const response = await fetch('http://web:8080/api/mcp/tokens' + path, {
      method: body ? 'POST' : 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
      headers: {
        Authorization: 'Bearer ' + access,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    })
    assert.match(response.headers.get('cache-control') ?? '', /no-store/)
    return response
  }
  const write = role === 'mentor' && process.argv[2] === '--write'
  const settings = {
    name: 'MCP demo check',
    scopes: write ? ['tasks:read', 'tasks:write'] : ['tasks:read'],
    expiresAtUnix: Math.floor(Date.now() / 1000) + 120,
    requestId: crypto.randomUUID(),
  }
  const created = await request('', settings)
  if (role === 'developer' && created.status === 403) {
    console.log('Developer issuance denied')
    return
  }
  assert(created.ok, 'Creation returned ' + created.status)
  const issued = await created.json()
  const id = issued.metadata.tokenId
  const headers = { Authorization: 'Bearer ' + issued.token }
  const client = new Client({ name: 'forge-demo', version: '1' })
  try {
    assert.equal(role, 'mentor')
    assert.deepEqual(issued.metadata.scopes, settings.scopes)
    assert.equal((await request('', settings)).status, 409)
    let path = '?pageSize=100'
    while (true) {
      const page = await (await request(path)).json()
      assert(page.tokens.every((t) => !('token' in t)))
      if (page.tokens.some((t) => t.tokenId === id)) break
      assert(page.nextPageToken)
      path = '?pageSize=100&pageToken=' + encodeURIComponent(page.nextPageToken)
    }
    console.log('One-time creation and metadata listing verified')
    if (write) {
      execFileSync(
        process.execPath,
        ['src/check-tools.ts', 'FRG', 'demo-dev'],
        {
          stdio: ['ignore', 'inherit', 'inherit'],
          timeout: 90000,
          env: { ...process.env, FORGE_PAT: issued.token },
        },
      )
    }
    await client.connect(
      new StreamableHTTPClientTransport(url, {
        requestInit: { headers, redirect: 'error' },
      }),
    )
    const { tools } = await client.listTools()
    assert.deepEqual(tools.map((t) => t.name).sort(), [
      'add_comment',
      'create_task',
      'get_task',
      'handoff',
      'list_projects',
      'list_tasks',
      'my_tasks',
      'search',
      'update_task',
    ])
    const result = await client.callTool({
      name: 'get_task',
      arguments: { task_id: 'demo-filter' },
    })
    assert.equal(result.structuredContent?.task?.task_id, 'demo-filter')
    const prompt = await client.getPrompt({
      name: 'review_task',
      arguments: { task_id: 'demo-filter' },
    })
    assert(prompt.messages.some((m) => m.content.text?.includes('demo-filter')))
    console.log('Nine MCP tools, mentor task read and review prompt verified')
  } finally {
    try {
      const revoked = await request('/' + id + '/revoke', {
        requestId: crypto.randomUUID(),
      })
      assert(revoked.ok && (await revoked.json()).revoked)
    } finally {
      await client.close()
    }
  }
  const denied = await fetch(url, {
    method: 'POST',
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  })
  assert.equal(denied.status, 401)
  console.log('Revoked credential rejected')
}

try {
  const [developer, mentor] = readFileSync(0, 'utf8').trim().split(/\r?\n/)
  assert(developer && mentor)
  await check('developer', developer)
  await check('mentor', mentor)
} catch (err) {
  console.error(
    'MCP demo check failed',
    err.name,
    typeof err.code === 'number' ? err.code : '',
  )
  process.exitCode = 1
}
