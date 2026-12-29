import { startServer } from '@taicode/common-server'
import type { FastifyInstance } from 'fastify'
import type { Server } from 'node:http'
import type { RuntimeEnvironment } from '@common/runtime-profile'
import { managementTokenFilePath, removeManagementToken, writeManagementToken } from '@server/management/token-file'
import { server } from './app'
import { setManagementRuntimeState } from './runtime-state'

export interface ManagementServerOptions {
  host?: string
  port?: number
  environment?: RuntimeEnvironment
  /** 控制台静态产物根目录。给了才托管。 */
  webRoot?: string | null
  /** 本次启动的管理 API 凭证。生产形态下没给即 fail-closed。 */
  token?: string | null
  /** 数据目录。给了才把凭证写成文件，供同用户的其他进程读取。 */
  dataDir?: string | null
}

let instance: FastifyInstance | null = null
let startupPromise: Promise<Server> | null = null
let tokenFileDataDir: string | null = null

const FRAMEWORK_SIGNAL_EVENTS = ['SIGINT', 'SIGTERM', 'uncaughtException', 'unhandledRejection'] as const
type FrameworkSignalEvent = (typeof FRAMEWORK_SIGNAL_EVENTS)[number]
type ProcessListener = (...args: unknown[]) => void

/**
 * `@taicode/common-server` 的 `startServer()` 默认把当前进程当成最终宿主：收到
 * `SIGTERM` / `SIGINT` 时先关 Fastify，再用 `process.exit()` 结束整个进程。
 *
 * OSW 的进程归属恰好相反：桌面形态由 Electron 主进程通过 RPC 关闭服务；CLI 形态
 * 还要先停代理、关数据库、删运行时文件与 token。框架若抢先 `process.exit()`，
 * 命令行会在收尾中途被截断（Docker 的 `SIGTERM` 就能稳定复现），留下旧锁与凭证。
 *
 * 因而在 `startServer()` 返回后摘掉它新增的四个进程级监听器，进程信号统一由宿主
 * 管理。Fastify 自己的 `onClose` 清理不受影响，关闭实例时框架再次 remove 也只是 no-op。
 */
function snapshotProcessListeners(): Map<FrameworkSignalEvent, Set<ProcessListener>> {
  return new Map(
    FRAMEWORK_SIGNAL_EVENTS.map(event => [
      event,
      new Set(process.listeners(event) as unknown as ProcessListener[]),
    ]),
  )
}

function removeAddedProcessListeners(snapshot: Map<FrameworkSignalEvent, Set<ProcessListener>>): void {
  for (const event of FRAMEWORK_SIGNAL_EVENTS) {
    const previous = snapshot.get(event) ?? new Set<ProcessListener>()
    for (const listener of process.listeners(event) as unknown as ProcessListener[]) {
      if (!previous.has(listener)) process.removeListener(event, listener)
    }
  }
}

/**
 * 启动管理服务：构造 `defineServer` 产物 → common `startServer` → 监听成功后写凭证文件 →
 * 返回底层 Node `Server`（`ServerRuntime` 用它读 `listening` 与强制断开连接）。
 */
export function startManagementServer(options: ManagementServerOptions = {}): Promise<Server> {
  const host = options.host ?? '127.0.0.1'
  const port = options.port ?? 9301
  console.log(`[management-lifecycle] start requested host=${host} port=${port} listening=${instance?.server.listening ?? false} startupPending=${Boolean(startupPromise)}`)
  if (instance?.server.listening) return Promise.resolve(instance.server)
  if (startupPromise) return startupPromise

  tokenFileDataDir = options.dataDir ?? null
  setManagementRuntimeState({
    environment: options.environment ?? 'production',
    host,
    port,
    webRoot: options.webRoot ?? null,
    token: options.token ?? null,
    dataDir: options.dataDir ?? null,
  })

  const startup = (async (): Promise<Server> => {
    let started: FastifyInstance
    const listenersBefore = snapshotProcessListeners()
    try {
      started = await startServer(server, { host, port })
    } catch (error) {
      console.error(`[management-lifecycle] listen error host=${host} port=${port}`, error)
      tokenFileDataDir = null
      throw error
    }
    removeAddedProcessListeners(listenersBefore)
    // 凭证文件必须在 resolve 之前写好：调用方拿到 server 就会去用（或者去停），
    // 而 `osw stop` 靠的正是这份文件。
    try {
      await publishTokenFile(options)
    } catch (error) {
      tokenFileDataDir = null
      await started.close()
      throw error
    }
    instance = started
    console.log(`[osw] management server listening on ${host}:${port}`)
    return started.server
  })()

  startupPromise = startup
  const forget = () => {
    if (startupPromise === startup) startupPromise = null
  }
  void startup.then(forget, forget)
  return startup
}

/**
 * 把凭证交给同一用户的其他进程。
 *
 * 写不进去就让启动失败：没有这份文件 `osw stop` / `osw status` 一律 401，而一个
 * 「起得来但停不掉」的进程比一次启动失败更难收拾。
 */
async function publishTokenFile(options: ManagementServerOptions): Promise<void> {
  const token = options.token ?? null
  const dataDir = options.dataDir ?? null
  if (token === null || dataDir === null) return
  try {
    await writeManagementToken(dataDir, token)
    console.log(`[management-lifecycle] management token written path=${managementTokenFilePath(dataDir)}`)
  } catch (error) {
    console.error(`[management-lifecycle] failed to write the management token path=${managementTokenFilePath(dataDir)}`, error)
    throw error
  }
}

/**
 * 停止管理服务：先删凭证文件，再关端口。
 *
 * 反过来的话，文件还在的那一小段时间里 `status` 会读到一份指向已关服务的凭证，
 * 把「未运行」报成「无响应」。
 */
export async function stopManagementServer(): Promise<void> {
  console.log(`[management-lifecycle] stop requested listening=${instance?.server.listening ?? false} startupPending=${Boolean(startupPromise)}`)
  if (startupPromise) await startupPromise
  const active = instance
  instance = null
  const dataDir = tokenFileDataDir
  tokenFileDataDir = null
  await removeTokenFile(dataDir)
  if (!active?.server.listening) {
    console.log('[management-lifecycle] stop skipped: server is not listening')
    return
  }
  console.log('[management-lifecycle] closing management server')
  active.server.closeIdleConnections?.()
  active.server.closeAllConnections?.()
  await active.close()
  console.log('[management-lifecycle] stop completed')
}

async function removeTokenFile(dataDir: string | null): Promise<void> {
  if (dataDir === null) return
  try {
    await removeManagementToken(dataDir)
    console.log(`[management-lifecycle] management token removed path=${managementTokenFilePath(dataDir)}`)
  } catch (error) {
    console.error(`[management-lifecycle] failed to remove the management token path=${managementTokenFilePath(dataDir)}`, error)
  }
}
