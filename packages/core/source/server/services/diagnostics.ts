import { z } from 'zod'
import {
  ModelConnectivityRequestSchema,
  type ModelConnectivityResult,
} from '@common/diagnostics'
import { CLIENT_REQUEST_ABORTED } from '@common/error-codes'
import { PROTOCOL_DISPLAY_NAMES, createProtocolAuthHeaders } from '@common/protocols'
import {
  OutboundProxyModeSchema,
  ProtocolSchema,
  type ApiErrorCode,
  type Protocol,
  type Provider,
} from '@common/schemas'
import { AppError } from '@server/errors'
import { buildDiagnosticBody } from '@server/management/diagnostics/probe-request'
import { buildGeminiUpstreamUrl } from '@server/proxy/protocols/google-gemini/url'
import { isWebSocketEndpoint } from '@server/proxy/routing/upstream-url'
import { outboundClient, secretsClient } from '../clients'
import { defineService } from '../units'
import { catalogService } from './catalog'

export interface FetchedProviderModel {
  id: string
  ownedBy: string | null
  displayName: string | null
  createdTime: number | null
}

export interface FetchProviderModelsResult {
  models: FetchedProviderModel[]
  matchedUrl: string
  attempts: { url: string; statusCode?: number; error?: string; errorCode?: ApiErrorCode }[]
}

export interface OutboundProxyTestResult {
  targetUrl: string
  statusCode: number
  durationMilliseconds: number
}

export const OutboundProxyTestSchema = z.object({
  mode: OutboundProxyModeSchema,
  proxyUrl: z.string(),
  bypass: z.string(),
  targetUrl: z.string().url(),
})

export const FetchProviderModelsSchema = z.object({
  protocol: ProtocolSchema,
  providerId: z.string().optional(),
  baseUrl: z.string().trim().min(1).optional(),
  apiKey: z.string().optional(),
}).refine(input => Boolean(input.providerId || input.baseUrl), {
  message: 'Either providerId or baseUrl must be provided',
})

export { ModelConnectivityRequestSchema }

export function resolveProbeUrl(draftUrl: string, providerUrl: string): string | null {
  const draft = draftUrl.trim()
  const base = providerUrl.trim()
  if (draft === '') return base === '' ? null : base
  if (base === '') return draft
  try {
    new URL(draft)
    return draft
  } catch {
    try {
      return new URL(draft, base).toString()
    } catch {
      return draft
    }
  }
}

export function buildModelListUrls(baseUrl: string): string[] {
  let parsed: URL
  try {
    parsed = new URL(baseUrl)
  } catch {
    return []
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return []

  const segments = parsed.pathname.replace(/\/+$/, '').split('/').filter(Boolean)
  const geminiActionIndex = segments.findIndex((segment, index) =>
    index > 0
    && segments[index - 1]!.toLowerCase() === 'models'
    && /:(?:generateContent|streamGenerateContent)$/i.test(segment))
  if (geminiActionIndex >= 0) segments.splice(geminiActionIndex)
  const resourceSegments = new Set(['chat', 'completions', 'responses', 'messages', 'models', 'embeddings'])
  const baseSegments = [...segments]
  while (baseSegments.length > 0 && resourceSegments.has(baseSegments[baseSegments.length - 1]!.toLowerCase())) {
    baseSegments.pop()
  }
  const base = baseSegments.join('/')
  const lastSegment = baseSegments[baseSegments.length - 1]?.toLowerCase() ?? ''
  const versioned = /^v\d/.test(lastSegment)

  const urls: string[] = []
  const build = (suffix: string) => {
    const candidate = new URL(parsed)
    candidate.search = ''
    candidate.pathname = base ? `${base}/${suffix}` : `/${suffix}`
    urls.push(candidate.toString())
  }
  build('models')
  if (!versioned) build('v1/models')
  return [...new Set(urls)]
}

export function parseModelListResponse(body: string): FetchedProviderModel[] | null {
  let json: unknown
  try {
    json = JSON.parse(body)
  } catch {
    return null
  }
  if (json === null || typeof json !== 'object' || Array.isArray(json)) return null
  const root = json as { data?: unknown; models?: unknown }
  const items: readonly unknown[] | null = Array.isArray(root.data)
    ? root.data
    : Array.isArray(root.models)
      ? root.models
      : null
  if (items === null) return null

  const models: FetchedProviderModel[] = []
  for (const item of items) {
    if (item === null || typeof item !== 'object') continue
    const record = item as Record<string, unknown>
    const rawId = typeof record.id === 'string'
      ? record.id
      : typeof record.name === 'string'
        ? record.name.replace(/^models\//i, '')
        : ''
    const id = rawId.trim()
    if (!id) continue
    const createdTime = typeof record.created === 'number'
      ? record.created
      : typeof record.created_at === 'string'
        ? Math.floor(new Date(record.created_at).getTime() / 1000)
        : typeof record.createTime === 'string'
          ? Math.floor(new Date(record.createTime).getTime() / 1000)
          : null
    models.push({
      id,
      ownedBy: typeof record.owned_by === 'string'
        ? record.owned_by
        : typeof record.publisher === 'string'
          ? record.publisher
          : null,
      displayName: typeof record.display_name === 'string'
        ? record.display_name
        : typeof record.displayName === 'string'
          ? record.displayName
          : null,
      createdTime: createdTime !== null && Number.isFinite(createdTime) ? createdTime : null,
    })
  }
  return models
}

function parseProbeUrl(url: string): URL | null {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed : null
  } catch {
    return null
  }
}

function readUpstreamMessage(body: string): string | null {
  try {
    const parsed = JSON.parse(body) as {
      errorMessage?: unknown
      error?: { message?: unknown } | string
      message?: unknown
    }
    if (typeof parsed.error === 'string' && parsed.error.trim()) return parsed.error
    if (
      typeof parsed.error === 'object'
      && parsed.error !== null
      && typeof parsed.error.message === 'string'
      && parsed.error.message.trim()
    ) {
      return parsed.error.message
    }
    if (typeof parsed.errorMessage === 'string' && parsed.errorMessage.trim()) return parsed.errorMessage
    if (typeof parsed.message === 'string' && parsed.message.trim()) return parsed.message
  } catch {
    // Non-JSON upstream responses fall back to the status code.
  }
  return null
}

function describeStatusFailure(statusCode: number, body: string): Pick<ModelConnectivityResult, 'errorCode' | 'errorMessage'> {
  const detail = readUpstreamMessage(body)
  if (statusCode === 401 || statusCode === 403) {
    return {
      errorCode: 'UPSTREAM_AUTH_FAILED',
      errorMessage: detail ?? 'The upstream rejected the credentials',
    }
  }
  return {
    errorCode: 'UPSTREAM_ERROR',
    errorMessage: detail ?? `HTTP ${statusCode}`,
  }
}

function classifyConnectionError(error: Error): AppError {
  if (error instanceof AppError) return error
  const message = error.message.toLowerCase()
  if (message.includes('407') || message.includes('proxy authentication')) {
    return new AppError(
      'OUTBOUND_PROXY_AUTH_REQUIRED',
      502,
      'The outbound proxy requires authentication, check the credentials',
      { cause: error },
    )
  }
  if (message.includes('tunnel') || message.includes('connect response')) {
    return new AppError(
      'OUTBOUND_PROXY_TUNNEL_REJECTED',
      502,
      'The outbound proxy rejected the tunnel',
      { cause: error },
    )
  }
  return new AppError(
    'OUTBOUND_PROXY_UNREACHABLE',
    502,
    'Could not reach the target through the current settings',
    { cause: error },
  )
}

interface ProbeInput {
  provider: Provider
  apiKey: string | null
  providerUrl: string
  modelName: string
  protocol: Protocol
  draftUrl: string
  signal: AbortSignal
}

interface ModelListFetchResult {
  ok: boolean
  statusCode?: number
  error?: string
  errorCode?: ApiErrorCode
  models: FetchedProviderModel[]
}

/** Outbound diagnostics and provider-model discovery over injected clients and catalog state. */
export const diagnosticsService = defineService({
  name: 'diagnostics',
  uses: [catalogService, outboundClient, secretsClient] as const,
  create: context => {
    const catalog = context.services.catalog
    const outbound = context.clients.outbound
    const secrets = context.clients.secrets
    const network = outbound.coreNetworkClient

    async function classifyConnectivityError(error: unknown): Promise<Pick<ModelConnectivityResult, 'errorCode' | 'errorMessage'>> {
      const message = error instanceof Error ? error.message : String(error)
      if (message.includes('CLIENT_REQUEST_ABORTED')) {
        return { errorCode: 'CLIENT_REQUEST_ABORTED', errorMessage: 'The connectivity test was cancelled' }
      }
      if (outbound.isOutboundProxyConnectionError(error)) {
        return { errorCode: 'OUTBOUND_PROXY_UNREACHABLE', errorMessage: message }
      }
      if (await outbound.classifyInternetConnectivity() === 'offline') {
        return {
          errorCode: 'INTERNET_UNAVAILABLE',
          errorMessage: 'This device cannot access the internet; check Wi-Fi, Ethernet, or network settings',
        }
      }
      if (/timeout/i.test(message)) {
        return { errorCode: 'UPSTREAM_TIMEOUT', errorMessage: message }
      }
      return { errorCode: 'UPSTREAM_UNAVAILABLE', errorMessage: message }
    }

    async function probeEndpoint(input: ProbeInput): Promise<ModelConnectivityResult> {
      const { provider, protocol } = input
      const startedAt = Date.now()
      const fail = (
        error: Omit<
          ModelConnectivityResult,
          'protocol' | 'success' | 'durationMilliseconds' | 'endpointUrl'
        >,
      ): ModelConnectivityResult => ({
        protocol,
        endpointUrl: null,
        success: false,
        durationMilliseconds: Date.now() - startedAt,
        ...error,
      })

      const url = resolveProbeUrl(input.draftUrl, input.providerUrl)
      if (url === null) {
        return fail({
          errorCode: 'ENDPOINT_URL_MISSING',
          errorParams: { providerName: provider.name, protocols: PROTOCOL_DISPLAY_NAMES[protocol] },
          errorMessage: `Provider ${provider.name} has no upstream url for ${protocol}`,
        })
      }
      if (isWebSocketEndpoint(url)) {
        return fail({
          errorCode: 'TRANSPORT_NOT_IMPLEMENTED',
          errorMessage: 'The connectivity test does not support websocket endpoints',
        })
      }
      try {
        const requestUrl = protocol === 'google-gemini'
          ? buildGeminiUpstreamUrl(url, input.modelName, false)
          : url
        const parsed = parseProbeUrl(requestUrl)
        if (parsed === null) {
          return fail({ errorCode: 'VALIDATION_ERROR', errorMessage: `Invalid upstream url: ${requestUrl}` })
        }
        const response = await network.requestHttpBuffered(
          parsed,
          {
            hostname: parsed.hostname,
            port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
            path: parsed.pathname + parsed.search,
            method: 'POST',
            headers: {
              ...createProtocolAuthHeaders(protocol, input.apiKey, null),
              accept: 'application/json',
              'content-type': 'application/json',
            },
            timeout: provider.timeoutMilliseconds,
            signal: input.signal,
          },
          Buffer.from(buildDiagnosticBody(protocol, input.modelName, false, 'streaming', { stream: false })),
        )
        const success = response.statusCode >= 200 && response.statusCode < 400
        return {
          protocol,
          endpointUrl: requestUrl,
          success,
          statusCode: response.statusCode,
          durationMilliseconds: Date.now() - startedAt,
          ...(success ? {} : describeStatusFailure(response.statusCode, response.body)),
        }
      } catch (error) {
        return fail({ ...await classifyConnectivityError(error) })
      }
    }

    async function testModelConnectivity(input: z.infer<typeof ModelConnectivityRequestSchema>, signal: AbortSignal): Promise<ModelConnectivityResult[] | null> {
      const provider = await catalog.getProvider(input.providerId)
      if (!provider) {
        throw new AppError('NOT_FOUND', 404, `Provider not found: ${input.providerId}`, {
          details: { providerId: input.providerId },
        })
      }
      const controller = new AbortController()
      const onAbort = () => controller.abort()
      signal.addEventListener('abort', onAbort, { once: true })
      if (signal.aborted) controller.abort()

      try {
        const providerUrls = new Map(
          (await catalog.listProviderEndpoints(provider.id))
            .filter(endpoint => endpoint.enabled && endpoint.url.trim().length > 0)
            .map(endpoint => [endpoint.protocol, endpoint.url.trim()] as const),
        )
        const apiKey = await secrets.get(provider.apiKeyReference)
        const results: ModelConnectivityResult[] = []
        for (const endpoint of input.endpoints) {
          if (controller.signal.aborted) break
          results.push(await probeEndpoint({
            provider,
            apiKey,
            providerUrl: providerUrls.get(endpoint.protocol) ?? '',
            modelName: input.modelName,
            protocol: endpoint.protocol,
            draftUrl: endpoint.endpointUrl,
            signal: controller.signal,
          }))
        }
        return controller.signal.aborted ? null : results
      } finally {
        signal.removeEventListener('abort', onAbort)
      }
    }

    async function classifyModelListError(error: unknown, signal: AbortSignal): Promise<Pick<ModelListFetchResult, 'errorCode' | 'error'>> {
      const message = error instanceof Error ? error.message : String(error)
      if (signal.aborted) return { errorCode: 'CLIENT_REQUEST_ABORTED', error: 'The client cancelled the request' }
      if (outbound.isOutboundProxyConnectionError(error)) {
        return { errorCode: 'OUTBOUND_PROXY_UNREACHABLE', error: message }
      }
      if (await outbound.classifyInternetConnectivity() === 'offline') {
        return {
          errorCode: 'INTERNET_UNAVAILABLE',
          error: 'This device cannot access the internet; check Wi-Fi, Ethernet, or network settings',
        }
      }
      if (/timeout/i.test(message)) return { errorCode: 'UPSTREAM_TIMEOUT', error: message }
      return { errorCode: 'UPSTREAM_UNAVAILABLE', error: message }
    }

    async function fetchModelList(urlPath: string, protocol: Protocol, apiKey: string | null, timeout: number, signal: AbortSignal): Promise<ModelListFetchResult> {
      const parsed = new URL(urlPath)
      try {
        const response = await network.requestHttpBuffered(parsed, {
          hostname: parsed.hostname,
          port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
          path: parsed.pathname + parsed.search,
          method: 'GET',
          headers: { ...createProtocolAuthHeaders(protocol, apiKey, null), Accept: 'application/json' },
          timeout,
          signal,
        }, Buffer.alloc(0))
        if (response.statusCode < 200 || response.statusCode >= 300) {
          return { ok: false, statusCode: response.statusCode, models: [] }
        }
        const models = parseModelListResponse(response.body)
        return {
          ok: models !== null,
          statusCode: response.statusCode,
          error: models === null ? 'Response is not a valid model list JSON payload' : undefined,
          models: models ?? [],
        }
      } catch (error) {
        return { ok: false, ...await classifyModelListError(error, signal), models: [] }
      }
    }

    async function fetchProviderModels(input: z.infer<typeof FetchProviderModelsSchema>, signal: AbortSignal): Promise<FetchProviderModelsResult | null> {
      const controller = new AbortController()
      const onAbort = () => controller.abort()
      signal.addEventListener('abort', onAbort, { once: true })
      if (signal.aborted) controller.abort()

      try {
        let baseUrl = input.baseUrl ?? ''
        let apiKey = input.apiKey ?? null
        let timeout = 10000
        let providerName = ''

        if (input.providerId) {
          const provider = await catalog.getProvider(input.providerId)
          if (!provider) {
            throw new AppError('NOT_FOUND', 404, `Provider not found: ${input.providerId}`, {
              details: { providerId: input.providerId },
            })
          }
          providerName = provider.name
          if (!baseUrl) {
            const endpoint = (await catalog.listProviderEndpoints(provider.id))
              .find(candidate => candidate.enabled && candidate.protocol === input.protocol)
            baseUrl = endpoint?.url.trim() ?? ''
          }
          if (!apiKey) apiKey = await secrets.get(provider.apiKeyReference)
          timeout = provider.timeoutMilliseconds
        }

        if (!baseUrl) {
          throw new AppError(
            'ENDPOINT_URL_MISSING',
            400,
            `Provider ${providerName} has no upstream url for ${input.protocol}`,
            { details: { providerName, protocols: PROTOCOL_DISPLAY_NAMES[input.protocol] } },
          )
        }

        const candidates = buildModelListUrls(baseUrl)
        const attempts: FetchProviderModelsResult['attempts'] = []
        for (const url of candidates) {
          if (controller.signal.aborted) return null
          const result = await fetchModelList(url, input.protocol, apiKey, timeout, controller.signal)
          if (result.ok) return { models: result.models, matchedUrl: url, attempts }
          attempts.push({
            url,
            statusCode: result.statusCode,
            error: result.error,
            errorCode: result.errorCode,
          })
        }

        const authFailed = attempts.some(attempt => attempt.statusCode === 401 || attempt.statusCode === 403)
        if (attempts.some(attempt => attempt.errorCode === 'OUTBOUND_PROXY_UNREACHABLE')) {
          throw new AppError(
            'OUTBOUND_PROXY_UNREACHABLE',
            502,
            'Could not reach the upstream through the configured outbound proxy',
          )
        }
        if (attempts.some(attempt => attempt.errorCode === 'INTERNET_UNAVAILABLE')) {
          throw new AppError(
            'INTERNET_UNAVAILABLE',
            502,
            'This device cannot access the internet; check Wi-Fi, Ethernet, or network settings',
          )
        }
        if (attempts.some(attempt => attempt.errorCode === 'UPSTREAM_UNAVAILABLE')) {
          throw new AppError(
            'UPSTREAM_UNAVAILABLE',
            502,
            'Network connectivity failed or the upstream service is unreachable; check host network connectivity, DNS, and outbound proxy settings',
          )
        }
        if (attempts.some(attempt => attempt.errorCode === 'UPSTREAM_TIMEOUT')) {
          throw new AppError('UPSTREAM_TIMEOUT', 504, 'The upstream model-list request timed out')
        }
        throw new AppError(
          authFailed ? 'UPSTREAM_AUTH_FAILED' : 'UPSTREAM_MODELS_UNAVAILABLE',
          502,
          authFailed
            ? 'The upstream rejected the credentials'
            : 'Could not fetch the model list from the upstream, check the base URL and protocol match',
        )
      } finally {
        signal.removeEventListener('abort', onAbort)
      }
    }

    async function testOutboundProxy(input: z.infer<typeof OutboundProxyTestSchema>, signal: AbortSignal): Promise<OutboundProxyTestResult> {
      const target = new URL(input.targetUrl)
      if (target.protocol !== 'http:' && target.protocol !== 'https:') {
        throw new AppError('VALIDATION_ERROR', 400, 'The test target must use HTTP or HTTPS')
      }
      try {
        outbound.validateOutboundProxyModeAndUrl(input.mode, input.proxyUrl)
      } catch (error) {
        throw new AppError('VALIDATION_ERROR', 400, (error as Error).message, { cause: error })
      }

      const connector = outbound.create(
        () => ({
          outboundProxyMode: input.mode,
          outboundProxyUrl: input.proxyUrl,
          outboundProxyBypass: input.bypass,
        }),
        outbound.systemProxyResolver(),
      )
      await connector.initialize()
      const client = outbound.createCoreNetworkClient(connector)
      const startedAt = Date.now()
      let activeRequest: ReturnType<typeof client.requestHttp> | null = null
      const onAbort = () => activeRequest?.destroy(
        new AppError(CLIENT_REQUEST_ABORTED, 499, 'The client cancelled the request'),
      )
      signal.addEventListener('abort', onAbort, { once: true })

      try {
        return await new Promise<OutboundProxyTestResult>((resolve, reject) => {
          activeRequest = client.requestHttp(
            target,
            {
              hostname: target.hostname,
              port: target.port || (target.protocol === 'https:' ? 443 : 80),
              path: target.pathname + target.search,
              method: 'GET',
              headers: { Accept: '*/*', 'User-Agent': 'OSW-Proxy-Test' },
              timeout: 15000,
            },
            Buffer.alloc(0),
            {
              onResponse: response => {
                response.resume()
                resolve({
                  targetUrl: target.toString(),
                  statusCode: response.statusCode ?? 0,
                  durationMilliseconds: Date.now() - startedAt,
                })
              },
              onError: error => reject(classifyConnectionError(error)),
              onTimeout: request => request.destroy(
                new AppError('UPSTREAM_TIMEOUT', 504, 'The outbound proxy connection test timed out'),
              ),
            },
          )
        })
      } finally {
        signal.removeEventListener('abort', onAbort)
        connector.destroy()
      }
    }

    return {
      testModelConnectivity,
      fetchProviderModels,
      testOutboundProxy,
    }
  },
})
