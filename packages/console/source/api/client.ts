import type { ApiResponse } from '@common/schemas'
import { getRuntimeProfile } from '@common/runtime-profile'

interface RequestOptions {
  signal?: AbortSignal
}

/** 与 common-web 平台注入的 `fetch` 同形，便于在 `defineClient` 里替换。 */
export type ManagementFetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>

/**
 * 管理 API 的基地址。
 *
 * 控制台产物只编一份，却要在三种形态下都能找到管理服务，所以基地址必须在**运行时**算：
 *
 * 1. 宿主显式注入（`window.__OSW__`）——注入了就照办；
 * 2. 页面本身就是管理服务发出来的（`http(s):`）——同源，`/api` 就在旁边；
 * 3. 其余（Electron 的 `file://`、Vite dev server）——退回构建期预设端口。
 */
let resolvedApiBase: string | null = null

export function resolveApiBase(): string {
  if (resolvedApiBase) return resolvedApiBase

  const profile = getRuntimeProfile(import.meta.env.DEV ? 'development' : 'production')
  resolvedApiBase = resolveApiBaseFromEnvironment(profile.managementApiUrl)
  return resolvedApiBase
}

function resolveApiBaseFromEnvironment(fallback: string): string {
  const injected = typeof window === 'undefined' ? undefined : window.__OSW__?.apiBase
  if (injected) return injected.replace(/\/+$/, '')

  if (import.meta.env.DEV) return fallback

  const location = typeof window === 'undefined' ? undefined : window.location
  if (location && (location.protocol === 'http:' || location.protocol === 'https:')) {
    return `${location.origin}/api`
  }

  return fallback
}

/**
 * 管理 API 的请求头。
 *
 * 凭证来自宿主注入的 `window.__OSW__.apiToken`；没有注入时不带这个头——开发形态本就不校验。
 */
function buildHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  const token = typeof window === 'undefined' ? undefined : window.__OSW__?.apiToken
  if (token) headers['X-OSW-Token'] = token
  return headers
}

async function openStreamWith(fetchImpl: ManagementFetch, path: string, options: RequestOptions = {}): Promise<ReadableStream<Uint8Array>> {
  const response = await fetchImpl(`${resolveApiBase()}${path}`, {
    method: 'POST',
    headers: buildHeaders(),
    body: JSON.stringify({}),
    signal: options.signal,
  })
  if (!response.ok || response.body === null) {
    throw new Error(`management service refused the stream (HTTP ${response.status})`)
  }
  return response.body
}

async function requestWith<T>(fetchImpl: ManagementFetch, path: string, body: unknown = {}, options: RequestOptions = {}): Promise<ApiResponse<T>> {
  try {
    const response = await fetchImpl(`${resolveApiBase()}${path}`, {
      method: 'POST',
      headers: buildHeaders(),
      body: JSON.stringify(body),
      signal: options.signal,
    })
    const contentType = response.headers.get('content-type') ?? ''
    if (!contentType.includes('application/json')) {
      return { status: 'INVALID_RESPONSE', message: `management service returned a non-JSON response (HTTP ${response.status})`, data: null }
    }
    const result = (await response.json()) as ApiResponse<T>
    if (!response.ok && result.status === 'SUCCESS') {
      return { status: 'HTTP_ERROR', message: `management service request failed (HTTP ${response.status})`, data: null }
    }
    return result
  } catch (error) {
    return { status: 'NETWORK_ERROR', message: (error as Error).message, data: null }
  }
}

/**
 * 以一份具体的 `fetch` 构造管理 API 客户端。
 *
 * `defineClient` 用它把 common-web 平台注入的请求出口接进来；模块级导出的
 * `request` / `openStream` 仍走宿主全局 `fetch`，供现有数据层直接调用。
 */
export function createManagementClient(fetchImpl: ManagementFetch) {
  return {
    resolveApiBase,
    openStream: (path: string, options?: RequestOptions) => openStreamWith(fetchImpl, path, options),
    request: <T>(path: string, body?: unknown, options?: RequestOptions) => requestWith<T>(fetchImpl, path, body, options),
  }
}

export type ManagementClient = ReturnType<typeof createManagementClient>

export function openStream(path: string, options: RequestOptions = {}): Promise<ReadableStream<Uint8Array>> {
  return openStreamWith(globalThis.fetch, path, options)
}

export function request<T>(path: string, body: unknown = {}, options: RequestOptions = {}): Promise<ApiResponse<T>> {
  return requestWith<T>(globalThis.fetch, path, body, options)
}
