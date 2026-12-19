import type { ModelTestMode } from '@common/schemas'
import { padPrompt, resolveDiagnosticPrompt } from '../shared/diagnostic-body'

export interface DiagnosticBodyOptions {
  prompt?: string
  inputLength?: number
  stream?: boolean
}

export function buildDiagnosticBody(_modelId: string, _converted: boolean, mode: ModelTestMode = 'streaming', options: DiagnosticBodyOptions = {}): string {
  const prompt = padPrompt(resolveDiagnosticPrompt(mode, options.prompt), options.inputLength ?? 0)
  return JSON.stringify({
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
  })
}
