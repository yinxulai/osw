import type { ProtocolDescriptor } from '../descriptor'
import { createGeminiEnvelope } from './envelope'
import { GoogleGeminiNativeAdapter } from './adapters'

const generateContentEnvelope = createGeminiEnvelope()

export const googleGeminiDescriptor: ProtocolDescriptor = {
  id: 'google-gemini',
  endpoints: [
    {
      id: 'generate-content',
      match: [
        { method: 'POST', path: '/v1beta/models/{model}:generateContent' },
        { method: 'POST', path: '/v1/models/{model}:generateContent' },
        { method: 'POST', path: '/v1beta/models/{model}:streamGenerateContent' },
        { method: 'POST', path: '/v1/models/{model}:streamGenerateContent' },
      ],
      envelope: generateContentEnvelope,
    },
  ],
  createAdapters: () => [new GoogleGeminiNativeAdapter()],
}
