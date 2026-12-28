import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { registerOverview } from '../lib/overview-server.js'

test('registerOverview 注册只读的 prefix 路由', () => {
  let captured = null
  const ctx = {
    inject(names, callback) {
      assert.deepEqual(names, ['webServer'])
      callback({
        webServer: {
          register(options) {
            captured = options
            return () => {}
          },
        },
        effect(fn) {
          return fn()
        },
      })
    },
  }
  registerOverview(ctx)
  assert.ok(captured)
  assert.equal(captured.kind, 'prefix')
  assert.equal(captured.path, '/rsi-overview/api')
  assert.equal(captured.auth, 'required')
  assert.equal(typeof captured.handler, 'function')
})

test('registerOverview 在缺少 inject 的空 ctx 上不抛错', () => {
  assert.doesNotThrow(() => registerOverview({}))
  assert.doesNotThrow(() => registerOverview(null))
})

test('registerOverview 在 DSH 0.4 从工作区默认环境主目录发现项目', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rsi-overview-env-'))
  const cwd = path.join(root, 'env-workspace')
  fs.mkdirSync(path.join(cwd, '.rsi', 'evidence'), { recursive: true })
  fs.writeFileSync(path.join(cwd, '.rsi', 'evidence', 'events.jsonl'), JSON.stringify({
    ts: '2026-12-28T09:00:00Z', source: 'feedback', tool: 'rsi-run',
  }) + '\n')

  let captured = null
  const registry = {
    list: () => [
      { id: 'w-env', title: '环境工作区', defaultEnvironmentId: 'env-main' },
      { id: 'w-broken', title: '不可用环境', defaultEnvironmentId: 'env-broken' },
    ],
    environments: {
      mainDirectory(id) {
        if (id === 'env-main') return cwd
        throw new Error('environment is unavailable')
      },
    },
  }
  const ctx = {
    get(name) {
      return name === 'workspaceRegistry' ? registry : undefined
    },
    inject(names, callback) {
      assert.deepEqual(names, ['webServer'])
      callback({
        get(name) {
          return name === 'webServer' ? this.webServer : undefined
        },
        webServer: {
          register(options) {
            captured = options
            return () => {}
          },
        },
        effect(fn) {
          return fn()
        },
      })
    },
  }

  try {
    registerOverview(ctx)
    assert.ok(captured)
    let status = 0
    let body = ''
    const res = {
      setHeader() {},
      writeHead(code) { status = code },
      end(text) { body = String(text) },
    }
    await captured.handler({
      url: '/rsi-overview/api/?scope=global',
      method: 'GET',
      async *[Symbol.asyncIterator]() {},
    }, res)
    assert.equal(status, 200)
    const payload = JSON.parse(body)
    assert.equal(payload.scope, 'global')
    assert.ok(payload.workspaces.some((item) => item.workspace === cwd && item.name === 'env-workspace'), '应发现默认环境主目录中的工作区')
    assert.equal(payload.resolution.tried.some((item) => String(item).includes('env-workspace')), true)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})
