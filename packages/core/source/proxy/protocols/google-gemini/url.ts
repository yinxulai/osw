export type GeminiAction = 'generateContent' | 'streamGenerateContent'

const GEMINI_MODEL_ROUTE = /\/models\/([^/]+?):(generateContent|streamGenerateContent)\/?$/i

export function actionForGeminiStream(stream: boolean): GeminiAction {
  return stream ? 'streamGenerateContent' : 'generateContent'
}

export function normalizeGeminiModelName(modelName: string): string {
  return modelName.trim().replace(/^models\//i, '')
}

export function readGeminiModelFromPathname(pathname: string): string | null {
  const match = GEMINI_MODEL_ROUTE.exec(pathname)
  if (!match) return null
  let decoded: string
  try {
    decoded = decodeURIComponent(match[1])
  } catch {
    return null
  }
  const modelName = normalizeGeminiModelName(decoded)
  return modelName || null
}

export function readGeminiActionFromPathname(pathname: string): GeminiAction | null {
  const match = GEMINI_MODEL_ROUTE.exec(pathname)
  if (!match) return null
  return match[2].toLowerCase() === 'streamgeneratecontent' ? 'streamGenerateContent' : 'generateContent'
}

function modelRouteBase(pathname: string): string {
  const withoutTrailingSlash = pathname.replace(/\/+$/, '')
  const withoutModelRoute = withoutTrailingSlash.replace(/\/models\/[^/]+?(?::(?:generateContent|streamGenerateContent))?$/i, '')
  return withoutModelRoute || '/v1beta'
}

/**
 * 把渠道端点地址拼成真正发往上游的 Gemini action URL。
 *
 * 配置的 endpointUrl 是完整 URL，填到 `/v1beta/models` 即可；代理在其后拼上
 * `/{model}:generateContent` 或 `/{model}:streamGenerateContent?alt=sse`。
 * 也兼容直接填写带 `{model}` 占位或具体模型段的完整 action URL——无论哪一种，
 * 模型都会替换为当前渠道模型的 `modelName`，action 都会跟随客户端流式形态切换。
 */
export function buildGeminiUpstreamUrl(endpointUrl: string, modelName: string, stream: boolean): string {
  const model = normalizeGeminiModelName(modelName)
  if (!model) throw new Error('The Gemini model name must be a non-empty string')

  const url = new URL(endpointUrl)
  const base = modelRouteBase(url.pathname)
  const modelsPath = /\/models$/i.test(base) ? base : `${base}/models`
  url.pathname = `${modelsPath}/${encodeURIComponent(model)}:${actionForGeminiStream(stream)}`
  if (stream) url.searchParams.set('alt', 'sse')
  else url.searchParams.delete('alt')
  return url.toString()
}

export function replaceGeminiModelInUrl(input: URL, modelName: string): URL {
  const model = normalizeGeminiModelName(modelName)
  if (!model) throw new Error('The Gemini model name must be a non-empty string')

  const url = new URL(input)
  const match = /^(.*\/models\/)([^/]+?)(:(?:generateContent|streamGenerateContent))(\/?)$/i.exec(url.pathname)
  if (!match) throw new Error('The Gemini request path must include /models/{model}:generateContent or :streamGenerateContent')
  url.pathname = `${match[1]}${encodeURIComponent(model)}${match[3]}${match[4]}`
  return url
}
