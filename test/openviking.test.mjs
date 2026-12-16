import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fetchOpenVikingSnapshot, resolveOpenVikingConfig } from '../lib/openviking.js'

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json' },
})

test('OpenViking 只读快照聚合健康、分类记忆、任务状态且不泄露 API Key', async () => {
  const config = { url: 'http://127.0.0.1:1933/', api_key: 'ov-secret-test-key' }
  const seen = []
  const fakeFetch = async (url, init) => {
    seen.push({ url, init })
    const parsed = new URL(url)
    if (parsed.pathname === '/health') {
      return json({ status: 'ok', healthy: true, version: 'v0.5.9', auth_mode: 'api_key', account_id: 'personal', user_id: 'alice', role: 'admin' })
    }
    if (parsed.pathname === '/ready') {
      return json({ status: 'ready', checks: { vectordb: 'ok', embedding: 'ok', ollama: { status: 'degraded' } } })
    }
    if (parsed.pathname === '/api/v1/fs/ls') {
      assert.equal(parsed.searchParams.get('uri'), 'viking://user/alice/memories')
      assert.equal(parsed.searchParams.get('recursive'), 'true')
      assert.equal(parsed.searchParams.get('output'), 'agent')
      assert.equal(parsed.searchParams.get('include_abstract'), 'true')
      assert.equal(parsed.searchParams.get('include_overview'), 'false')
      return json({
        status: 'ok',
        result: [
          { name: 'cases', isDir: true, rel_path: 'cases', uri: 'viking://user/alice/memories/cases' },
          { name: 'c.md', isDir: false, rel_path: 'cases/c.md', uri: 'viking://user/alice/memories/cases/c.md', modTime: '2026-12-16T17:15:10Z', size: 3850, abstract: '# Case title\n\n- recovered the API' },
          { name: 'e.md', isDir: false, rel_path: 'events/2026/12/e.md', uri: 'viking://user/alice/memories/events/2026/12/e.md', modTime: '2026-12-16T17:00:00Z', size: 500, abstract: '# Event\n\n- did thing' },
          { name: 'profile.md', isDir: false, rel_path: 'profile.md', uri: 'viking://user/alice/memories/profile.md', modTime: '2026-12-16T16:50:00Z', size: 200, abstract: 'Role: engineer' },
          { name: 'communication_style.md', isDir: false, rel_path: 'preferences/alice/communication_style.md', uri: 'viking://user/alice/memories/preferences/alice/communication_style.md', modTime: '2026-12-16T16:40:00Z', size: 276, abstract: 'Prefers concise updates' },
        ],
      })
    }
    if (parsed.pathname === '/api/v1/tasks') {
      assert.equal(parsed.searchParams.get('limit'), '100')
      return json({
        status: 'ok',
        result: [
          { task_id: '1', status: 'running' },
          { task_id: '2', status: 'running' },
          { task_id: '3', status: 'completed' },
          { task_id: '4', status: 'failed' },
          { task_id: '5', status: 'cancelled' },
        ],
      })
    }
    throw new Error('unexpected URL ' + url)
  }

  const snapshot = await fetchOpenVikingSnapshot({ config, fetchImpl: fakeFetch })
  assert.equal(seen.length, 4)
  for (const request of seen) assert.equal(request.init.headers.authorization, 'Bearer ' + config.api_key)
  assert.equal(snapshot.endpoint, 'http://127.0.0.1:1933')
  assert.equal(snapshot.service.healthy, true)
  assert.equal(snapshot.service.ready, true)
  assert.equal(snapshot.service.version, 'v0.5.9')
  assert.equal(snapshot.service.userId, 'alice')
  assert.deepEqual(snapshot.service.checks, [
    { id: 'vectordb', status: 'ok' },
    { id: 'embedding', status: 'ok' },
    { id: 'ollama', status: 'degraded' },
  ])
  assert.equal(snapshot.memory.total, 4, '目录不应计入记忆条目数')
  assert.deepEqual(snapshot.memory.categories, [
    { id: 'profile', count: 1 },
    { id: 'preferences', count: 1 },
    { id: 'events', count: 1 },
    { id: 'cases', count: 1 },
  ])
  assert.deepEqual(snapshot.memory.entries.map((entry) => entry.path), [
    'cases/c.md',
    'events/2026/12/e.md',
    'profile.md',
    'preferences/alice/communication_style.md',
  ])
  assert.equal(snapshot.memory.entries[0].title, 'c')
  assert.equal(snapshot.memory.entries[1].category, 'events')
  assert.equal(snapshot.memory.entries[0].preview, 'Case title • recovered the API')
  assert.equal(snapshot.memory.entries[0].updatedAt, '2026-12-16T17:15:10.000Z')
  assert.equal(snapshot.memory.truncated, false)
  assert.equal(snapshot.tasks.available, true)
  assert.equal(snapshot.tasks.total, 5)
  assert.deepEqual(snapshot.tasks.counts, { running: 2, pending: 0, completed: 1, failed: 1, cancelled: 1 })
  assert.ok(!JSON.stringify(snapshot).includes(config.api_key), '响应不得包含 OpenViking API Key')
})

test('OpenViking 配置读取支持默认文件与环境变量覆盖，并拒绝缺失凭证或非 HTTP 地址', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'rsi-ov-config-'))
  try {
    fs.mkdirSync(path.join(home, '.openviking'))
    fs.writeFileSync(path.join(home, '.openviking', 'ovcli.conf'), JSON.stringify({
      url: 'http://127.0.0.1:1999/',
      api_key: 'from-file-key',
    }))
    assert.deepEqual(resolveOpenVikingConfig({ homedir: home, env: {} }), {
      url: 'http://127.0.0.1:1999',
      apiKey: 'from-file-key',
    })
    assert.deepEqual(resolveOpenVikingConfig({
      homedir: home,
      env: { OPENVIKING_URL: 'https://ov.internal.example/base/', OPENVIKING_API_KEY: 'from-env-key' },
    }), {
      url: 'https://ov.internal.example/base',
      apiKey: 'from-env-key',
    })
    assert.throws(() => resolveOpenVikingConfig({ config: { url: 'http://127.0.0.1:1999' }, env: {} }), /未找到 OpenViking 访问凭证/)
    assert.throws(() => resolveOpenVikingConfig({ config: { url: 'ftp://127.0.0.1:1999', api_key: 'x' }, env: {} }), /仅支持 http 或 https/)
    assert.throws(() => resolveOpenVikingConfig({ config: { url: 'not a url', api_key: 'x' }, env: {} }), /地址配置无效/)
  } finally {
    fs.rmSync(home, { recursive: true, force: true })
  }
})

test('OpenViking 请求失败不泄露凭证，任务接口异常时仍可展示记忆', async () => {
  const config = { url: 'http://127.0.0.1:9', api_key: 'ov-private-error-key' }
  const unauthorized = async () => json({ status: 'error', error: { code: 'UNAUTHORIZED', message: 'invalid credential' } }, 401)
  await assert.rejects(fetchOpenVikingSnapshot({ config, fetchImpl: unauthorized }), (error) => {
    assert.match(error.message, /HTTP 401/)
    assert.ok(!error.message.includes(config.api_key))
    return true
  })

  const offline = async () => { throw new Error('connect ECONNREFUSED 127.0.0.1:9') }
  await assert.rejects(fetchOpenVikingSnapshot({ config, fetchImpl: offline }), (error) => {
    assert.match(error.message, /无法连接 OpenViking/)
    assert.ok(!error.message.includes(config.api_key))
    return true
  })

  const tasksDown = async (url) => {
    const parsed = new URL(url)
    if (parsed.pathname === '/health') return json({ status: 'ok', healthy: true, version: 'v0.5.9', user_id: 'alice' })
    if (parsed.pathname === '/ready') return json({ status: 'ready', checks: {} })
    if (parsed.pathname === '/api/v1/fs/ls') {
      return json({ status: 'ok', result: [{ rel_path: 'soul.md', uri: 'viking://user/alice/memories/soul.md', isDir: false, modTime: '2026-12-15T17:13:31Z', size: 583, abstract: 'Core' }] })
    }
    if (parsed.pathname === '/api/v1/tasks') return json({ status: 'error', error: { message: 'task store busy' } }, 500)
    throw new Error('unexpected URL ' + url)
  }
  const snapshot = await fetchOpenVikingSnapshot({ config, fetchImpl: tasksDown })
  assert.equal(snapshot.memory.total, 1)
  assert.equal(snapshot.memory.entries[0].category, 'soul')
  assert.equal(snapshot.tasks.available, false)
  assert.match(snapshot.tasks.error, /HTTP 500/)
  assert.ok(!JSON.stringify(snapshot).includes(config.api_key))
})
