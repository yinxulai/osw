import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  INTERNET_PROBE_URLS,
  classifyInternetConnectivity,
  configureInternetConnectivity,
  resetInternetConnectivity,
} from './internet-connectivity'

const network = vi.hoisted(() => ({
  requestHttpBuffered: vi.fn(),
}))

vi.mock('@server/infrastructure/network/core-network', () => ({
  coreNetworkClient: {
    requestHttp: vi.fn(),
    requestHttpBuffered: network.requestHttpBuffered,
  },
}))

describe('internet connectivity', () => {
  beforeEach(() => {
    resetInternetConnectivity()
    network.requestHttpBuffered.mockReset()
  })

  afterEach(() => {
    resetInternetConnectivity()
  })

  it('宿主明确离线时直接判离线，不发探测请求', async () => {
    configureInternetConnectivity(async () => false)

    await expect(classifyInternetConnectivity()).resolves.toBe('offline')
    expect(network.requestHttpBuffered).not.toHaveBeenCalled()
  })

  it('宿主说在线时，只要任意独立端点返回 2xx 就判在线', async () => {
    configureInternetConnectivity(async () => true)
    network.requestHttpBuffered.mockImplementation(async url => {
      const value = String(url)
      if (value === INTERNET_PROBE_URLS[1]) {
        return { statusCode: 200, headers: {}, body: '<HTML><BODY>Success</BODY></HTML>' }
      }
      return { statusCode: 503, headers: {}, body: 'blocked' }
    })

    await expect(classifyInternetConnectivity()).resolves.toBe('online')
  })

  it('宿主说在线但所有端点都失败时判离线', async () => {
    configureInternetConnectivity(async () => true)
    network.requestHttpBuffered.mockResolvedValue({ statusCode: 503, headers: {}, body: 'blocked' })

    await expect(classifyInternetConnectivity()).resolves.toBe('offline')
  })

  it('宿主状态读取失败时返回 unknown，不把无法判断说成断网', async () => {
    configureInternetConnectivity(async () => {
      throw new Error('host bridge failed')
    })

    await expect(classifyInternetConnectivity()).resolves.toBe('unknown')
    expect(network.requestHttpBuffered).not.toHaveBeenCalled()
  })

  it('没有注入宿主状态时保持 unknown，且不触发网络探测', async () => {
    await expect(classifyInternetConnectivity()).resolves.toBe('unknown')
    expect(network.requestHttpBuffered).not.toHaveBeenCalled()
  })

  it('短暂缓存结果，避免一次请求重复探测多个候选地址', async () => {
    configureInternetConnectivity(async () => true)
    network.requestHttpBuffered.mockResolvedValue({ statusCode: 204, headers: {}, body: '' })

    await expect(classifyInternetConnectivity()).resolves.toBe('online')
    await expect(classifyInternetConnectivity()).resolves.toBe('online')
    expect(network.requestHttpBuffered).toHaveBeenCalledTimes(INTERNET_PROBE_URLS.length)
  })

  it('宿主状态优先于联网探测缓存，系统刚断网时立即返回离线', async () => {
    let online = true
    configureInternetConnectivity(async () => online)
    network.requestHttpBuffered.mockResolvedValue({ statusCode: 204, headers: {}, body: '' })

    await expect(classifyInternetConnectivity()).resolves.toBe('online')
    online = false
    await expect(classifyInternetConnectivity()).resolves.toBe('offline')
    expect(network.requestHttpBuffered).toHaveBeenCalledTimes(INTERNET_PROBE_URLS.length)
  })
})
