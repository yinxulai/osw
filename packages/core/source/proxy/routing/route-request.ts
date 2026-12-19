import type { WorkflowProtocol, WorkflowRequestPayload } from '@common/router/types'
import type { HeaderMap } from '../contracts'
import { matchProtocolEndpoint } from '../protocols/registry'

/**
 * 把协议封装读出的请求模型投影到路由视图的 `request.body.model`。
 *
 * 只生成路由用的请求副本，不改真正发往上游的原始正文。
 */
export function withRouteRequestModel(request: WorkflowRequestPayload, model: string): WorkflowRequestPayload {
  const body = request.body && typeof request.body === 'object' && !Array.isArray(request.body)
    ? request.body
    : {}
  return { ...request, body: { ...body, model } }
}

/**
 * 按与真实代理入口相同的协议封装，把 URL 中的模型投影到路由视图。
 *
 * 路由工作台的试运行不经过 `handleProxyRequest`，但引擎读到的必须是同一份路由视图；
 * Gemini 这类模型只写在 URL 里的协议，若少了这一步，试运行就会与线上路由得出不同结果。
 */
export function projectRouteRequestModel(request: WorkflowRequestPayload, declaredProtocol?: WorkflowProtocol): WorkflowRequestPayload {
  const path = request.path
  if (!path) return request
  let url: URL
  try {
    url = new URL(path, 'http://localhost')
  } catch {
    return request
  }

  const endpoint = matchProtocolEndpoint(request.method ?? 'POST', url.pathname)
  if (!endpoint) return request
  if (declaredProtocol && declaredProtocol !== 'unknown' && declaredProtocol !== endpoint.protocol) {
    return request
  }

  const body = request.body && typeof request.body === 'object' && !Array.isArray(request.body)
    ? request.body
    : {}
  const result = endpoint.envelope.readModel({
    headers: (request.headers ?? {}) as HeaderMap,
    body: Buffer.from(JSON.stringify(body)),
    url,
  })
  if (!result.ok) return request
  return withRouteRequestModel(request, result.model)
}
