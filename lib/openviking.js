import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { isoNow } from './fsx.js'

const OPENVIKING_TIMEOUT_MS = 5000
const OPENVIKING_TASK_LIMIT = 100
const OPENVIKING_MEMORY_LIMIT = 200
const OPENVIKING_PREVIEW_LIMIT = 320

const CATEGORY_ORDER = ['profile', 'soul', 'preferences', 'entities', 'events', 'cases', 'experiences', 'trajectories', 'patterns', 'tools', 'skills', 'other']
const TASK_STATUSES = ['running', 'pending', 'completed', 'failed', 'cancelled']

function shortMessage(error, limit = 240) {
  const message = error instanceof Error ? error.message : String(error ?? '')
  return message.replace(/\s+/g, ' ').trim().slice(0, limit)
}

/**
 * 读取本机 OpenViking CLI 客户端配置。优先使用环境变量，便于测试或临时切换实例。
 * 返回值含访问凭证，只供服务端请求使用，绝不直接返回给浏览器。
 */
export function resolveOpenVikingConfig(options = {}) {
  const env = options.env ?? process.env
  const homedir = options.homedir ?? os.homedir()
  const configFile = options.configFile ?? path.join(homedir, '.openviking', 'ovcli.conf')
  let stored = {}
  if (options.config && typeof options.config === 'object') {
    stored = options.config
  } else {
    try {
      if (fs.existsSync(configFile)) stored = JSON.parse(fs.readFileSync(configFile, 'utf8'))
    } catch (error) {
      throw new Error('无法读取 OpenViking 客户端配置：' + shortMessage(error))
    }
  }
  const rawUrl = String(env.OPENVIKING_URL || stored.url || 'http://127.0.0.1:1933').trim()
  let parsed
  try {
    parsed = new URL(rawUrl)
  } catch {
    throw new Error('OpenViking 地址配置无效')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('OpenViking 地址仅支持 http 或 https')
  parsed.username = ''
  parsed.password = ''
  parsed.search = ''
  parsed.hash = ''
  const url = parsed.toString().replace(/\/+$/, '')
  const apiKey = String(env.OPENVIKING_API_KEY || stored.api_key || '').trim()
  if (!apiKey) throw new Error('未找到 OpenViking 访问凭证；请配置 ~/.openviking/ovcli.conf 或 OPENVIKING_API_KEY')
  return { url, apiKey }
}

function memoryTitle(relPath) {
  const filename = relPath.split('/').filter(Boolean).pop() || relPath
  return filename.replace(/\.md$/i, '').replace(/_/g, ' ').slice(0, 140)
}

function memoryPreview(value) {
  let text = String(value ?? '').replace(/\r\n?/g, '\n')
  text = text.replace(/^#{1,6}\s*/gm, '').replace(/^\s*[-*]\s+/gm, '• ').replace(/\s+/g, ' ').trim()
  if (!text) return ''
  return text.length > OPENVIKING_PREVIEW_LIMIT ? text.slice(0, OPENVIKING_PREVIEW_LIMIT) + '…' : text
}

function normalizeChecks(checks) {
  if (!checks || typeof checks !== 'object') return []
  return Object.entries(checks).map(([id, value]) => {
    if (value && typeof value === 'object') {
      return { id, status: String(value.status ?? 'unknown') }
    }
    return { id, status: String(value ?? 'unknown') }
  })
}

function normalizeMemoryList(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.result)) {
    throw new Error('OpenViking 返回了无法识别的记忆列表')
  }
  const files = raw.result.filter((item) => item && item.isDir !== true && typeof item.rel_path === 'string' && item.rel_path)
  const byCategory = new Map()
  const entries = []
  for (const item of files) {
    const relPath = item.rel_path.replace(/\\/g, '/')
    const firstSegment = relPath.split('/')[0]
    const category = relPath.includes('/') ? firstSegment : firstSegment.replace(/\.md$/i, '')
    const key = category || 'other'
    byCategory.set(key, (byCategory.get(key) || 0) + 1)
    const rawUpdated = String(item.modTime ?? '')
    const updatedAt = rawUpdated && !Number.isNaN(Date.parse(rawUpdated)) ? new Date(rawUpdated).toISOString() : ''
    entries.push({
      uri: String(item.uri ?? ''),
      path: relPath,
      title: memoryTitle(relPath),
      category: key,
      updatedAt,
      size: Number.isFinite(Number(item.size)) ? Number(item.size) : 0,
      preview: memoryPreview(item.abstract),
    })
  }
  entries.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)) || a.path.localeCompare(b.path))
  const categories = [...byCategory.entries()]
    .map(([id, count]) => ({ id, count }))
    .sort((a, b) => {
      const left = CATEGORY_ORDER.indexOf(a.id)
      const right = CATEGORY_ORDER.indexOf(b.id)
      const orderA = left === -1 ? CATEGORY_ORDER.length : left
      const orderB = right === -1 ? CATEGORY_ORDER.length : right
      return orderA - orderB || a.id.localeCompare(b.id)
    })
  return {
    total: files.length,
    categories,
    entries: entries.slice(0, OPENVIKING_MEMORY_LIMIT),
    truncated: files.length > OPENVIKING_MEMORY_LIMIT,
  }
}

function normalizeTasks(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.result)) {
    throw new Error('OpenViking 返回了无法识别的任务列表')
  }
  const counts = {}
  for (const status of TASK_STATUSES) counts[status] = 0
  for (const item of raw.result) {
    const status = String(item?.status ?? 'unknown')
    counts[status] = (counts[status] || 0) + 1
  }
  return { available: true, total: raw.result.length, counts }
}

function makeRequester(fetchImpl, config, timeoutMs) {
  return async function requestJson(resource, query = {}) {
    const url = new URL(config.url + resource)
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null) url.searchParams.set(key, String(value))
    }
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    if (typeof timer.unref === 'function') timer.unref()
    let response
    try {
      response = await fetchImpl(url.toString(), {
        method: 'GET',
        headers: { authorization: 'Bearer ' + config.apiKey, accept: 'application/json' },
        signal: controller.signal,
      })
    } catch (error) {
      if (controller.signal.aborted) throw new Error('OpenViking 请求超时')
      throw new Error('无法连接 OpenViking：' + shortMessage(error))
    } finally {
      clearTimeout(timer)
    }
    let payload = null
    try {
      payload = await response.json()
    } catch {
      if (controller.signal.aborted) throw new Error('OpenViking 响应超时')
      throw new Error('OpenViking 返回了非 JSON 响应（HTTP ' + response.status + '）')
    }
    if (!response.ok) {
      const detail = payload && payload.error && typeof payload.error.message === 'string' ? '：' + shortMessage(payload.error.message, 160) : ''
      throw new Error('OpenViking 返回 HTTP ' + response.status + detail)
    }
    return payload
  }
}

/**
 * 只读聚合本机 OpenViking 的健康、个人记忆与后台任务状态。
 * 返回的数据不含 API Key；认证只存在于 Node 端到 OpenViking 的请求头中。
 */
export async function fetchOpenVikingSnapshot(options = {}) {
  const config = resolveOpenVikingConfig(options)
  const fetchImpl = options.fetchImpl ?? globalThis.fetch
  if (typeof fetchImpl !== 'function') throw new Error('当前运行时没有可用的 fetch')
  const timeoutMs = Number.isFinite(Number(options.timeoutMs)) && Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : OPENVIKING_TIMEOUT_MS
  const requestJson = makeRequester(fetchImpl, config, timeoutMs)

  const [health, ready] = await Promise.all([requestJson('/health'), requestJson('/ready')])
  if (!health || typeof health !== 'object') throw new Error('OpenViking 健康检查返回为空')
  const userId = String(health.user_id ?? '').trim()
  if (!userId) throw new Error('OpenViking 健康检查未返回当前用户标识')
  if (userId.includes('/') || userId.includes('..')) throw new Error('OpenViking 返回了无效的用户标识')

  const [listing, taskResult] = await Promise.all([
    requestJson('/api/v1/fs/ls', {
      uri: 'viking://user/' + userId + '/memories',
      recursive: 'true',
      output: 'agent',
      include_abstract: 'true',
      include_overview: 'false',
      node_limit: '500',
    }),
    requestJson('/api/v1/tasks', { limit: OPENVIKING_TASK_LIMIT }).catch((error) => ({ __error: shortMessage(error) })),
  ])
  const memory = normalizeMemoryList(listing)
  let tasks
  if (taskResult && taskResult.__error) tasks = { available: false, total: 0, counts: {}, error: taskResult.__error }
  else {
    try {
      tasks = normalizeTasks(taskResult)
    } catch (error) {
      tasks = { available: false, total: 0, counts: {}, error: shortMessage(error) }
    }
  }
  return {
    generatedAt: isoNow(),
    endpoint: config.url,
    service: {
      healthy: health.healthy === true || health.status === 'ok',
      ready: ready?.status === 'ready',
      version: String(health.version ?? ''),
      authMode: String(health.auth_mode ?? ''),
      accountId: String(health.account_id ?? ''),
      userId,
      role: String(health.role ?? ''),
      checks: normalizeChecks(ready?.checks),
    },
    memory,
    tasks,
  }
}

export { OPENVIKING_MEMORY_LIMIT, OPENVIKING_PREVIEW_LIMIT }
