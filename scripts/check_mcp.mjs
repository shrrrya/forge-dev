// Mounted in the MCP image. Credentials stay in memory for this check.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { credentials, Metadata, status } from '@grpc/grpc-js'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { Tokens, call } from './src/live.ts'

const identity = new Tokens(
  process.env.PAT_GRPC_ADDR,
  credentials.createSsl(readFileSync(process.env.PAT_CERT_FILE)),
)
const url = new URL('http://127.0.0.1:8083/mcp')
async function login(role, password) {
  const response = await fetch('http://gateway:8080/api/login', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: role + '@example.com', password }),
  })
  assert(response.ok)
  const { accessToken } = await response.json()
  assert(accessToken)
  const md = new Metadata()
  md.set('authorization', 'Bearer ' + accessToken)
  return md
}

async function check(role, password) {
  const md = await login(role, password)
  let issued
  try {
    issued = await call(
      identity,
      'CreatePersonalAccessToken',
      {
        name: 'MCP demo check',
        scopes: ['tasks:read'],
        expires_at_unix: Math.floor(Date.now() / 1000) + 120,
        request_id: crypto.randomUUID(),
      },
      md,
    )
  } catch (err) {
    if (role === 'developer' && err.code === status.PERMISSION_DENIED) {
      console.log('Developer issuance denied')
      return
    }
    throw err
  }
  const headers = { Authorization: 'Bearer ' + issued.token }
  const client = new Client({ name: 'forge-demo', version: '1' })
  try {
    assert.equal(role, 'mentor')
    assert.deepEqual(issued.metadata.scopes, ['tasks:read'])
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
      const result = await call(
        identity,
        'RevokePersonalAccessToken',
        {
          token_id: issued.metadata.token_id,
          request_id: crypto.randomUUID(),
        },
        md,
      )
      assert(result.revoked)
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
} finally {
  identity.close()
}
