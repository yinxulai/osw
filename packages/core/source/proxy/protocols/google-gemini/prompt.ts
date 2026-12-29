import type { PromptInvocation } from '@common/router/types'

export function buildPromptBody(invocation: PromptInvocation): string {
  const system = invocation.systemPrompt.trim()
  return JSON.stringify({
    ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
    contents: invocation.prompt
      ? [{ role: 'user', parts: [{ text: invocation.prompt }] }]
      : [],
    generationConfig: {
      temperature: invocation.temperature,
      maxOutputTokens: invocation.maxTokens,
    },
  })
}

export function extractReplyText(payload: Record<string, unknown>): string {
  const candidates = Array.isArray(payload.candidates) ? payload.candidates : []
  let text = ''
  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) continue
    const content = (candidate as Record<string, unknown>).content
    if (!content || typeof content !== 'object' || Array.isArray(content)) continue
    const parts = (content as Record<string, unknown>).parts
    if (!Array.isArray(parts)) continue
    for (const part of parts) {
      if (!part || typeof part !== 'object' || Array.isArray(part)) continue
      const record = part as Record<string, unknown>
      if (record.thought === true) continue
      if (typeof record.text === 'string') text += record.text
    }
  }
  return text
}
