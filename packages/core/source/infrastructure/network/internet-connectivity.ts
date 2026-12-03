import { coreNetworkClient } from './core-network'

/**
 * Electron/操作系统告诉我们「本机有没有网络」；它不知道网络能不能真的出去
 * （常见于只有局域网、DNS 坏了或连到了 captive portal）。
 *
 * 所以这里分两层：宿主先给一个便宜的在线状态，在线时再用几个独立端点做短超时探测。
 * 只有明确离线才返回 `offline`；宿主没有注入状态（例如独立 CLI）时返回 `unknown`，
 * 让调用方维持原来的上游错误分类。
 */
export type NetworkOnlineResolver = () => boolean | Promise<boolean>
export type InternetConnectivity = 'online' | 'offline' | 'unknown'
type ProbedInternetConnectivity = Exclude<InternetConnectivity, 'unknown'>

export const INTERNET_PROBE_TIMEOUT_MILLISECONDS = 2_500

interface InternetProbeTarget {
  readonly url: string
  isSuccessBody(body: string): boolean
}

/**
 * 选三个不同运营方的公开探测地址：
 * - Microsoft 的 NCSI 是 Windows 默认联网检查；
 * - Apple 的 captive portal 端点是 macOS/iOS 常用检查；
 * - Cloudflare 的边缘节点覆盖面广，也能避免只依赖单一厂商。
 *
 * 不把 Google `generate_204` 当唯一目标：它在部分企业网络和中国大陆网络会被阻断，
 * 无法区分「本机没网」与「单一服务不可达」。
 */
const INTERNET_PROBE_TARGETS: readonly InternetProbeTarget[] = [
  {
    url: 'https://www.msftconnecttest.com/connecttest.txt',
    isSuccessBody: body => /Microsoft Connect Test/i.test(body),
  },
  {
    url: 'https://captive.apple.com/hotspot-detect.html',
    isSuccessBody: body => /Success/i.test(body),
  },
  {
    url: 'https://www.cloudflare.com/cdn-cgi/trace',
    isSuccessBody: body => /^(fl|h|ip|colo)=/m.test(body),
  },
] as const

export const INTERNET_PROBE_URLS = INTERNET_PROBE_TARGETS.map(target => target.url)

const CACHE_MILLISECONDS: Record<ProbedInternetConnectivity, number> = {
  online: 10_000,
  offline: 3_000,
}

let networkOnlineResolver: NetworkOnlineResolver | null = null
let cached: { value: InternetConnectivity; expiresAt: number } | null = null
let pendingCheck: Promise<ProbedInternetConnectivity> | null = null
let generation = 0

export function configureInternetConnectivity(resolver?: NetworkOnlineResolver): void {
  generation += 1
  networkOnlineResolver = resolver ?? null
  cached = null
  pendingCheck = null
}

export function resetInternetConnectivity(): void {
  configureInternetConnectivity()
}

export async function classifyInternetConnectivity(): Promise<InternetConnectivity> {
  const resolver = networkOnlineResolver
  if (resolver === null) return 'unknown'

  let hostOnline: boolean
  try {
    hostOnline = await resolver()
  } catch {
    // 读不到宿主状态不等于没网；交给后续网络错误继续按原分类处理。
    return 'unknown'
  }
  if (!hostOnline) {
    cached = null
    return 'offline'
  }

  if (cached !== null && cached.expiresAt > Date.now()) {
    return cached.value
  }
  if (pendingCheck !== null) return pendingCheck

  const activeGeneration = generation
  pendingCheck = probeInternetEndpoints()
    .then(value => {
      if (generation === activeGeneration) {
        cached = {
          value,
          expiresAt: Date.now() + CACHE_MILLISECONDS[value],
        }
      }
      return value
    })
    .finally(() => {
      if (generation === activeGeneration) pendingCheck = null
    })
  return pendingCheck
}

async function probeInternetEndpoints(): Promise<ProbedInternetConnectivity> {
  const controller = new AbortController()

  return new Promise(resolve => {
    let remaining = INTERNET_PROBE_URLS.length
    let settled = false

    const settle = (value: ProbedInternetConnectivity) => {
      if (settled) return
      settled = true
      controller.abort()
      resolve(value)
    }

    for (const target of INTERNET_PROBE_TARGETS) {
      void probeInternetEndpoint(target, controller.signal).then(
        online => {
          if (online) {
            settle('online')
            return
          }
          remaining -= 1
          if (remaining === 0) settle('offline')
        },
        () => {
          remaining -= 1
          if (remaining === 0) settle('offline')
        },
      )
    }
  })
}

async function probeInternetEndpoint(target: InternetProbeTarget, signal: AbortSignal): Promise<boolean> {
  const url = new URL(target.url)
  const response = await coreNetworkClient.requestHttpBuffered(
    url,
    {
      hostname: url.hostname,
      port: url.port || (url.protocol === 'https:' ? 443 : 80),
      path: url.pathname + url.search,
      method: 'GET',
      headers: {
        Accept: '*/*',
        'User-Agent': 'OSW-Connectivity-Probe',
      },
      timeout: INTERNET_PROBE_TIMEOUT_MILLISECONDS,
      signal,
    },
    Buffer.alloc(0),
  )
  if (response.statusCode < 200 || response.statusCode >= 300) return false
  // captive portal 可能把任意 2xx HTML 页返回给探测地址；正文也要符合该服务的成功响应，
  // 才能把「连到门户页」与「真的出去了」分开。
  return response.statusCode === 204 || target.isSuccessBody(response.body)
}
