import { describe, expect, it } from 'vitest'
import type { Protocol } from '@common/schemas'
import { CONVERTIBLE_PROTOCOLS, isConvertible } from '@common/protocols'
import { convertRequestBody } from './request-conversion'
import { convertResponseBody, createSseConverter, parseSseIncremental, serializeSseEvent } from './response-conversion'
import { ToolNameRegistry } from './tool-name-registry'

function request(protocol: Protocol, body: Record<string, unknown>): Buffer {
  return Buffer.from(JSON.stringify({ ...body, _protocol: protocol }))
}

function parseBody(buffer: Buffer): Record<string, unknown> {
  return JSON.parse(buffer.toString('utf8'))
}

/** 读出一帧 SSE 的 JSON 载荷。事件名在单独的 `event:` 行上，不能把整帧交给 JSON.parse。 */
function ssePayload(frame: string) {
  const data = frame.split('\n').find(line => line.startsWith('data:')) ?? ''
  return JSON.parse(data.slice(5).trim())
}

describe('isConvertible', () => {
  it('matches the registered conversion directions', () => {
    expect(isConvertible('openai-completions', 'anthropic-messages')).toBe(true)
    expect(isConvertible('openai-completions', 'openai-responses')).toBe(true)
    expect(isConvertible('anthropic-messages', 'openai-completions')).toBe(true)
    expect(isConvertible('openai-responses', 'anthropic-messages')).toBe(false)
    expect(isConvertible('openai-completions', 'openai-completions')).toBe(false)
    expect(Object.keys(CONVERTIBLE_PROTOCOLS)).toHaveLength(4)
    expect(isConvertible('google-gemini', 'openai-completions')).toBe(false)
  })
})

describe('convertRequestBody', () => {
  it('converts anthropic messages to openai completions', () => {
    const body = convertRequestBody(
      'anthropic-messages',
      'openai-completions',
      request('anthropic-messages', {
        system: 'be brief',
        max_tokens: 128,
        stream: true,
        messages: [
          { role: 'user', content: [{ type: 'text', text: 'hello' }] },
          { role: 'assistant', content: 'hi' },
        ],
      }),
      'gpt-test',
    )
    const parsed = JSON.parse(body.toString('utf8'))
    expect(parsed.model).toBe('gpt-test')
    expect(parsed.messages).toEqual([
      { role: 'system', content: 'be brief' },
      { role: 'user', content: 'hello' },
      { role: 'assistant', content: 'hi' },
    ])
    expect(parsed.max_tokens).toBe(128)
    expect(parsed.stream).toBe(true)
  })

  it('converts openai responses to openai completions', () => {
    const body = convertRequestBody(
      'openai-responses',
      'openai-completions',
      request('openai-responses', {
        instructions: 'sys',
        max_output_tokens: 64,
        input: [
          { role: 'user', content: [{ type: 'input_text', text: 'q' }] },
        ],
      }),
      'gpt-test',
    )
    const parsed = JSON.parse(body.toString('utf8'))
    expect(parsed.messages).toEqual([
      { role: 'system', content: 'sys' },
      { role: 'user', content: 'q' },
    ])
    expect(parsed.max_tokens).toBe(64)
  })

  it('converts openai completions to anthropic messages', () => {
    const body = convertRequestBody(
      'openai-completions',
      'anthropic-messages',
      request('openai-completions', {
        messages: [
          { role: 'system', content: 'sys' },
          { role: 'user', content: 'hi' },
        ],
        max_tokens: 100,
      }),
      'claude-test',
    )
    const parsed = JSON.parse(body.toString('utf8'))
    expect(parsed.model).toBe('claude-test')
    expect(parsed.system).toBe('sys')
    expect(parsed.messages).toEqual([{ role: 'user', content: [{ type: 'text', text: 'hi' }] }])
    expect(parsed.max_tokens).toBe(100)
  })

  it('rejects unsupported directions', () => {
    expect(() =>
      convertRequestBody('openai-responses', 'anthropic-messages', Buffer.from('{}'), 'm'),
    ).toThrow(/Unsupported protocol conversion direction/)
  })

  it('rejects native passthrough requests in conversion module', () => {
    expect(() =>
      convertRequestBody(
        'openai-completions',
        'openai-completions',
        request('openai-completions', { model: 'client-model', messages: [{ role: 'user', content: 'hi' }], extra: true }),
        'upstream-model',
      ),
    ).toThrow(/Same-protocol requests must not enter the conversion path/)
  })

  it('converts anthropic image blocks to openai image_url parts', () => {
    const body = convertRequestBody(
      'anthropic-messages',
      'openai-completions',
      request('anthropic-messages', {
        messages: [{
          role: 'user',
          content: [
            { type: 'text', text: 'look' },
            { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'QUJD' } },
          ],
        }],
      }),
      'gpt-test',
    )
    const parsed = parseBody(body)
    expect(parsed.messages).toEqual([{
      role: 'user',
      content: [
        { type: 'text', text: 'look' },
        { type: 'image_url', image_url: { url: 'data:image/png;base64,QUJD' } },
      ],
    }])
  })

  it('converts openai image_url data URLs to anthropic base64 sources', () => {
    const body = convertRequestBody(
      'openai-completions',
      'anthropic-messages',
      request('openai-completions', {
        messages: [{
          role: 'user',
          content: [
            { type: 'text', text: 'look' },
            { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,QkNERUZG' } },
          ],
        }],
      }),
      'claude-test',
    )
    const parsed = parseBody(body)
    expect(parsed.messages).toEqual([{
      role: 'user',
      content: [
        { type: 'text', text: 'look' },
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'QkNERUZG' } },
      ],
    }])
  })

  it('defaults anthropic max_tokens to 4096 and joins system messages', () => {
    const body = convertRequestBody(
      'openai-completions',
      'anthropic-messages',
      request('openai-completions', {
        messages: [
          { role: 'system', content: 'first' },
          { role: 'developer', content: 'second' },
          { role: 'user', content: 'hi' },
        ],
      }),
      'claude-test',
    )
    const parsed = parseBody(body)
    expect(parsed.system).toBe('first\n\nsecond')
    expect(parsed.max_tokens).toBe(4096)
  })

  it('maps sampling and stop parameters across protocols', () => {
    const body = convertRequestBody(
      'anthropic-messages',
      'openai-completions',
      request('anthropic-messages', {
        messages: [{ role: 'user', content: 'hi' }],
        max_tokens: 32,
        temperature: 0.2,
        top_p: 0.9,
        stop_sequences: ['END'],
      }),
      'gpt-test',
    )
    const parsed = parseBody(body)
    expect(parsed.temperature).toBe(0.2)
    expect(parsed.top_p).toBe(0.9)
    expect(parsed.stop).toEqual(['END'])
  })

  it('converts plain string responses input to a user message', () => {
    const body = convertRequestBody(
      'openai-responses',
      'openai-completions',
      Buffer.from(JSON.stringify({ input: [{ role: 'user', content: [{ type: 'input_text', text: 'just text' }] }] })),
      'gpt-test',
    )
    const parsed = parseBody(body)
    expect(parsed.messages).toEqual([{ role: 'user', content: 'just text' }])
  })

  it('preserves string content in responses message items', () => {
    const body = convertRequestBody(
      'openai-responses',
      'openai-completions',
      Buffer.from(JSON.stringify({ input: [{ role: 'user', content: 'plain text' }] })),
      'gpt-test',
    )
    const parsed = parseBody(body)
    expect(parsed.messages).toEqual([{ role: 'user', content: 'plain text' }])
  })

  it('maps explicit and automatic cache controls between OpenAI and Anthropic', () => {
    const anthropic = parseBody(convertRequestBody(
      'openai-completions',
      'anthropic-messages',
      request('openai-completions', {
        prompt_cache_options: { mode: 'implicit', ttl: '30m' },
        messages: [
          { role: 'system', content: [{ type: 'text', text: 'policy', prompt_cache_breakpoint: { mode: 'explicit' } }] },
          { role: 'user', content: [{ type: 'text', text: 'question', prompt_cache_breakpoint: { mode: 'explicit' } }] },
        ],
        tools: [{ type: 'function', prompt_cache_breakpoint: { mode: 'explicit' }, function: { name: 'lookup', parameters: { type: 'object' } } }],
      }),
      'claude-test',
    ))
    expect(anthropic.cache_control).toEqual({ type: 'ephemeral' })
    expect(anthropic.system).toEqual([{ type: 'text', text: 'policy', cache_control: { type: 'ephemeral' } }])
    expect(anthropic.messages).toEqual([{ role: 'user', content: [{ type: 'text', text: 'question', cache_control: { type: 'ephemeral' } }] }])
    expect(anthropic.tools).toEqual([{ name: 'lookup', description: '', input_schema: { type: 'object' } }])

    const openai = parseBody(convertRequestBody(
      'anthropic-messages',
      'openai-completions',
      request('anthropic-messages', {
        cache_control: { type: 'ephemeral' },
        system: [{ type: 'text', text: 'policy', cache_control: { type: 'ephemeral', ttl: '1h' } }],
        messages: [{ role: 'user', content: [{ type: 'text', text: 'question', cache_control: { type: 'ephemeral' } }] }],
        tools: [{ name: 'lookup', input_schema: { type: 'object' }, cache_control: { type: 'ephemeral' } }],
      }),
      'gpt-test',
    ))
    expect(openai.prompt_cache_options).toEqual({ mode: 'implicit' })
    expect(openai.messages).toEqual([
      { role: 'system', content: [{ type: 'text', text: 'policy', prompt_cache_breakpoint: { mode: 'explicit' } }] },
      { role: 'user', content: [{ type: 'text', text: 'question', prompt_cache_breakpoint: { mode: 'explicit' } }] },
    ])
    expect(openai.tools).toEqual([{ type: 'function', function: { name: 'lookup', description: '', parameters: { type: 'object' } } }])
  })

  it('preserves cache options and breakpoints across Responses to Completions', () => {
    const parsed = parseBody(convertRequestBody(
      'openai-responses',
      'openai-completions',
      request('openai-responses', {
        prompt_cache_key: 'tenant:1',
        prompt_cache_retention: '24h',
        prompt_cache_options: { mode: 'explicit' },
        input: [{ role: 'user', content: [
          { type: 'input_text', text: 'stable', prompt_cache_breakpoint: { mode: 'explicit' } },
          { type: 'input_image', image_url: 'https://example.com/reference.png', prompt_cache_breakpoint: { mode: 'explicit' } },
        ] }],
      }),
      'gpt-test',
    ))
    expect(parsed).toMatchObject({
      prompt_cache_key: 'tenant:1',
      prompt_cache_retention: '24h',
      prompt_cache_options: { mode: 'explicit' },
      messages: [{ role: 'user', content: [
        { type: 'text', text: 'stable', prompt_cache_breakpoint: { mode: 'explicit' } },
        { type: 'image_url', image_url: { url: 'https://example.com/reference.png' }, prompt_cache_breakpoint: { mode: 'explicit' } },
      ] }],
    })
  })
})

describe('convertResponseBody', () => {
  it('converts openai completion to anthropic message', () => {
    const body = convertResponseBody(
      'anthropic-messages',
      'openai-completions',
      Buffer.from(JSON.stringify({
        id: 'chatcmpl-1',
        model: 'gpt-test',
        choices: [{ index: 0, message: { role: 'assistant', content: 'answer' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 10, completion_tokens: 5, prompt_tokens_details: { cached_tokens: 3 } },
      })),
    )
    const parsed = JSON.parse(body.toString('utf8'))
    expect(parsed.type).toBe('message')
    expect(parsed.role).toBe('assistant')
    expect(parsed.content).toEqual([{ type: 'text', text: 'answer' }])
    expect(parsed.stop_reason).toBe('end_turn')
    expect(parsed.usage).toEqual({ input_tokens: 7, output_tokens: 5, cache_read_input_tokens: 3 })
  })

  it('splits OpenAI total input into uncached, cache read, and cache write tokens', () => {
    const parsed = parseBody(convertResponseBody(
      'anthropic-messages',
      'openai-completions',
      Buffer.from(JSON.stringify({
        choices: [{ message: { content: 'answer' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 20, completion_tokens: 4, prompt_tokens_details: { cached_tokens: 7, cache_write_tokens: 5 } },
      })),
    ))
    expect(parsed.usage).toEqual({ input_tokens: 8, output_tokens: 4, cache_read_input_tokens: 7, cache_creation_input_tokens: 5 })
  })

  it('clamps inconsistent OpenAI cache details without producing negative input', () => {
    const parsed = parseBody(convertResponseBody(
      'anthropic-messages',
      'openai-completions',
      Buffer.from(JSON.stringify({
        choices: [{ message: { content: 'answer' } }],
        usage: { input_tokens: 3, output_tokens: 1, input_tokens_details: { cached_tokens: 4, cache_write_tokens: 2 } },
      })),
    ))
    expect(parsed.usage).toEqual({ input_tokens: 0, output_tokens: 1, cache_read_input_tokens: 4, cache_creation_input_tokens: 2 })
  })

  it('converts anthropic message to openai completion', () => {
    const body = convertResponseBody(
      'openai-completions',
      'anthropic-messages',
      Buffer.from(JSON.stringify({
        id: 'msg_1',
        model: 'claude-test',
        content: [{ type: 'text', text: 'answer' }],
        stop_reason: 'end_turn',
        usage: { input_tokens: 7, output_tokens: 4 },
      })),
    )
    const parsed = JSON.parse(body.toString('utf8'))
    expect(parsed.object).toBe('chat.completion')
    expect(parsed.choices[0].message.content).toBe('answer')
    expect(parsed.choices[0].finish_reason).toBe('stop')
    expect(parsed.usage).toEqual({ prompt_tokens: 7, completion_tokens: 4, total_tokens: 11 })
  })

  it('aggregates Anthropic cache read and write into OpenAI total input', () => {
    const parsed = parseBody(convertResponseBody(
      'openai-completions',
      'anthropic-messages',
      Buffer.from(JSON.stringify({
        content: [{ type: 'text', text: 'answer' }],
        usage: { input_tokens: 8, output_tokens: 4, cache_read_input_tokens: 7, cache_creation_input_tokens: 5 },
      })),
    ))
    expect(parsed.usage).toEqual({
      prompt_tokens: 20,
      completion_tokens: 4,
      total_tokens: 24,
      prompt_tokens_details: { cached_tokens: 7, cache_write_tokens: 5 },
    })
  })

  it('converts openai completion to openai responses', () => {
    const body = convertResponseBody(
      'openai-responses',
      'openai-completions',
      Buffer.from(JSON.stringify({
        id: 'chatcmpl_2',
        model: 'gpt-test',
        choices: [{ index: 0, message: { role: 'assistant', content: 'answer' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 3, completion_tokens: 2 },
      })),
    )
    const parsed = parseBody(body)
    expect(parsed.object).toBe('response')
    expect(parsed.status).toBe('completed')
    expect(parsed.output).toEqual([{
      id: 'chatcmpl_2_msg',
      type: 'message',
      status: 'completed',
      role: 'assistant',
      content: [{ type: 'output_text', text: 'answer', annotations: [] }],
    }])
    expect(parsed.usage).toEqual({ input_tokens: 3, output_tokens: 2, total_tokens: 5 })
  })

  it('maps Responses cache usage details', () => {
    const parsed = parseBody(convertResponseBody(
      'openai-responses',
      'openai-completions',
      Buffer.from(JSON.stringify({
        choices: [{ message: { content: 'answer' } }],
        usage: { prompt_tokens: 20, completion_tokens: 4, prompt_tokens_details: { cached_tokens: 7, cache_write_tokens: 5 } },
      })),
    ))
    expect(parsed.usage).toEqual({
      input_tokens: 20,
      output_tokens: 4,
      total_tokens: 24,
      input_tokens_details: { cached_tokens: 7, cache_write_tokens: 5 },
    })
  })

  it('maps finish reasons across protocols', () => {
    const lengthBody = convertResponseBody(
      'anthropic-messages',
      'openai-completions',
      Buffer.from(JSON.stringify({ choices: [{ message: { content: 'x' }, finish_reason: 'length' }] })),
    )
    expect(parseBody(lengthBody).stop_reason).toBe('max_tokens')

    const toolBody = convertResponseBody(
      'anthropic-messages',
      'openai-completions',
      Buffer.from(JSON.stringify({ choices: [{ message: { content: 'x' }, finish_reason: 'tool_calls' }] })),
    )
    expect(parseBody(toolBody).stop_reason).toBe('tool_use')

    const maxTokensBody = convertResponseBody(
      'openai-completions',
      'anthropic-messages',
      Buffer.from(JSON.stringify({ content: [], stop_reason: 'max_tokens' })),
    )
    const maxTokensParsed = parseBody(maxTokensBody) as { choices: Array<{ finish_reason: string }> }
    expect(maxTokensParsed.choices[0].finish_reason).toBe('length')
  })

  it('rejects native passthrough responses in conversion module', () => {
    const body = Buffer.from('{"a":1}')
    expect(() => convertResponseBody('openai-completions', 'openai-completions', body)).toThrow(/Same-protocol responses must not enter the conversion path/)
  })

  it('rejects unsupported directions', () => {
    expect(() =>
      convertResponseBody('anthropic-messages', 'openai-responses', Buffer.from('{}')),
    ).toThrow(/Unsupported response conversion direction/)
  })
})

describe('SSE conversion', () => {
  it('parses incremental SSE events', () => {
    const [events, rest] = parseSseIncremental('data: {"a":1}\n\ndata: {"b"')
    expect(events).toEqual([{ event: undefined, data: '{"a":1}' }])
    expect(rest).toBe('data: {"b"')
  })

  it('parses named events and multi-line data', () => {
    const [events, rest] = parseSseIncremental('event: ping\ndata: l1\ndata: l2\n\n')
    expect(events).toEqual([{ event: 'ping', data: 'l1\nl2' }])
    expect(rest).toBe('')
  })

  it('round-trips through serializeSseEvent', () => {
    expect(serializeSseEvent({ event: 'x', data: '1' })).toBe('event: x\ndata: 1\n\n')
    expect(serializeSseEvent({ data: '2' })).toBe('data: 2\n\n')
  })

  it('converts openai chunks to the Anthropic message lifecycle', () => {
    const converter = createSseConverter('anthropic-messages', 'openai-completions')
    const out = converter.push(
      'data: {"id":"chat-1","model":"gpt-test","choices":[{"delta":{"content":"hi"}}]}\n\n'
      + 'data: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":2,"completion_tokens":2}}\n\n'
      + 'data: [DONE]\n\n',
    ) + (converter.finish?.() ?? '')
    const events = out.split('\n\n').filter(Boolean).map(item => ssePayload(item))
    expect(events.map(event => event.type)).toEqual([
      'message_start', 'content_block_start', 'content_block_delta',
      'content_block_stop', 'message_delta', 'message_stop',
    ])
    expect(events[0].message).toMatchObject({ id: 'chat-1', model: 'gpt-test', role: 'assistant' })
    expect(events[2].delta).toEqual({ type: 'text_delta', text: 'hi' })
    expect(events[4].usage).toEqual({ input_tokens: 2, output_tokens: 2 })
  })

  it('converts OpenAI streaming cache read and write usage to Anthropic', () => {
    const converter = createSseConverter('anthropic-messages', 'openai-completions')
    const out = converter.push(
      'data: {"choices":[{"delta":{"content":"hi"}}]}\n\n'
      + 'data: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":20,"completion_tokens":2,"prompt_tokens_details":{"cached_tokens":7,"cache_write_tokens":5}}}\n\n',
    )
    const events = out.split('\n\n').filter(Boolean).map(item => ssePayload(item))
    expect(events.find(event => event.type === 'message_delta').usage).toEqual({
      input_tokens: 8,
      output_tokens: 2,
      cache_read_input_tokens: 7,
      cache_creation_input_tokens: 5,
    })
  })

  it('converts streaming OpenAI tool calls to Anthropic tool_use blocks', () => {
    const converter = createSseConverter('anthropic-messages', 'openai-completions')
    const chunks = [
      { id: 'chat-2', choices: [{ delta: { tool_calls: [{ index: 0, id: 'call-1', function: { name: 'lookup' } }] } }] },
      { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '{\"q\":' } }] } }] },
      { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '\"x\"}' } }] }, finish_reason: 'tool_calls' }] },
    ]
    const out = chunks.map(chunk => converter.push(`data: ${JSON.stringify(chunk)}\n\n`)).join('') + (converter.finish?.() ?? '')
    const events = out.split('\n\n').filter(Boolean).map(item => ssePayload(item))
    expect(events.find(event => event.type === 'content_block_start').content_block).toMatchObject({ type: 'tool_use', id: 'call-1', name: 'lookup' })
    expect(events.filter(event => event.type === 'content_block_delta').map(event => event.delta.partial_json)).toEqual(['{\"q\":', '\"x\"}'])
    expect(events.at(-1).type).toBe('message_stop')
  })

  it('converts Anthropic lifecycle and tool deltas to OpenAI chunks', () => {
    const converter = createSseConverter('openai-completions', 'anthropic-messages')
    const out = converter.push(
      'event: message_start\ndata: {"type":"message_start","message":{"id":"msg-1","model":"claude-test"}}\n\n'
      + 'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"call-1","name":"lookup"}}\n\n'
      + 'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\\"q\\":"}}\n\n'
      + 'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"tool_use"},"usage":{"input_tokens":1,"output_tokens":2}}\n\n',
    )
    const events = out.split('\n\n').filter(Boolean).map(item => ssePayload(item))
    expect(events[0].choices[0].delta).toEqual({ role: 'assistant' })
    expect(events[1].choices[0].delta.tool_calls[0]).toMatchObject({ id: 'call-1', type: 'function', function: { name: 'lookup', arguments: '' } })
    expect(events[2].choices[0].delta.tool_calls[0].function.arguments).toBe('{\"q\":')
    expect(events[3].choices[0].finish_reason).toBe('tool_calls')
  })
  it('merges Anthropic start and delta usage before converting cache metrics', () => {
    const converter = createSseConverter('openai-completions', 'anthropic-messages')
    const out = converter.push(
      'event: message_start\ndata: {"type":"message_start","message":{"id":"msg-cache","model":"claude-test","usage":{"input_tokens":8,"output_tokens":0,"cache_read_input_tokens":7,"cache_creation_input_tokens":5}}}\n\n'
      + 'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":4}}\n\n',
    )
    const events = out.split('\n\n').filter(Boolean).map(item => ssePayload(item))
    expect(events.at(-1).usage).toEqual({
      prompt_tokens: 20,
      completion_tokens: 4,
      total_tokens: 24,
      prompt_tokens_details: { cached_tokens: 7, cache_write_tokens: 5 },
    })
  })
  it('rejects native passthrough streams in conversion module', () => {
    expect(() => createSseConverter('openai-completions', 'openai-completions')).toThrow(/Same-protocol streaming responses must not enter the conversion path/)
  })

  it('rejects unsupported streaming directions', () => {
    expect(() => createSseConverter('anthropic-messages', 'openai-responses')).toThrow(/Unsupported response conversion direction/)
  })

  it('buffers partial chunks split across pushes', () => {
    const converter = createSseConverter('anthropic-messages', 'openai-completions')
    expect(converter.push('data: {"choices":[{"delta":{"con')).toBe('')
    const out = converter.push('tent":"hi"}}]}\n\n')
    const events = out.split('\n\n').filter(Boolean)
    expect(events).toHaveLength(3)
    expect(ssePayload(events[2])).toEqual({
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'text_delta', text: 'hi' },
    })
  })

  it('consumes OpenAI DONE when producing Anthropic events', () => {
    const converter = createSseConverter('anthropic-messages', 'openai-completions')
    expect(converter.push('data: [DONE]\n\n')).toBe('')
  })

  it('flushes a trailing event without a blank line and then closes the message', () => {
    const converter = createSseConverter('anthropic-messages', 'openai-completions')
    converter.push('data: {"choices":[{"delta":{"content":"tail"}}]}\n\n')
    const flushed = converter.flush().split('\n\n').filter(Boolean).map(item => ssePayload(item))
    expect(flushed.map(event => event.type)).toEqual(['content_block_stop', 'message_delta', 'message_stop'])
    expect(converter.finish?.()).toBe('')

    const partial = createSseConverter('anthropic-messages', 'openai-completions')
    partial.push('data: {"choices":[{"delta":{"content":"end"}}]}')
    const tail = partial.flush()
    const tailEvents = tail.split('\n\n').filter(Boolean)
    expect(ssePayload(tailEvents[2])).toEqual({
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'text_delta', text: 'end' },
    })
  })

  it('converts openai chunks to the full openai responses event lifecycle', () => {
    const converter = createSseConverter('openai-responses', 'openai-completions')
    const out = converter.push(
      'data: {"id":"chat-1","model":"gpt-test","choices":[{"delta":{"content":"he"}}]}\n\n'
      + 'data: {"choices":[{"delta":{"content":"llo"}}]}\n\n'
      + 'data: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":4,"completion_tokens":1}}\n\n',
    )
    const events = out.split('\n\n').filter(Boolean).map(item => ssePayload(item))
    expect(events.map(event => event.type)).toEqual([
      'response.created',
      'response.in_progress',
      'response.output_item.added',
      'response.content_part.added',
      'response.output_text.delta',
      'response.output_text.delta',
      'response.output_text.done',
      'response.content_part.done',
      'response.output_item.done',
      'response.completed',
    ])
    expect(events[4].delta).toBe('he')
    expect(events.at(-1).response.output).toEqual([{
      id: 'chat-1_msg',
      type: 'message',
      status: 'completed',
      role: 'assistant',
      content: [{ type: 'output_text', text: 'hello', annotations: [] }],
    }])
    expect(events.at(-1).response.usage).toEqual({ input_tokens: 4, output_tokens: 1, total_tokens: 5 })
  })

  it('consumes OpenAI DONE when producing Responses events', () => {
    const converter = createSseConverter('openai-responses', 'openai-completions')
    expect(converter.push('data: [DONE]\n\n')).toBe('')
  })

  it('does not append a stray DONE marker for Responses clients', () => {
    const converter = createSseConverter('openai-responses', 'openai-completions')
    converter.push('data: {"id":"chat-9","choices":[{"delta":{"content":"x"}}]}\n\n')
    const events = converter.flush().split('\n\n').filter(Boolean).map(item => ssePayload(item))
    expect(events.map(event => event.type)).toEqual([
      'response.output_text.done',
      'response.content_part.done',
      'response.output_item.done',
      'response.completed',
    ])
  })

  it('writes a string payload type on the SSE event line', () => {
    const upstream = 'data: {"id":"chat-1","model":"gpt-test","choices":[{"delta":{"content":"hi"}}]}\n\n'
      + 'data: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":2,"completion_tokens":1}}\n\n'

    const anthropic = createSseConverter('anthropic-messages', 'openai-completions')
    const anthropicOut = anthropic.push(upstream) + (anthropic.finish?.() ?? '')
    const [anthropicEvents] = parseSseIncremental(anthropicOut)
    expect(anthropicEvents.map(event => event.event)).toEqual(anthropicEvents.map(event => JSON.parse(event.data).type))
    expect(anthropicEvents[0]?.event).toBe('message_start')

    const responses = createSseConverter('openai-responses', 'openai-completions')
    const responsesOut = responses.push(upstream) + (responses.finish?.() ?? '')
    const [responsesEvents] = parseSseIncremental(responsesOut)
    expect(responsesEvents.map(event => event.event)).toEqual(responsesEvents.map(event => JSON.parse(event.data).type))
    expect(responsesEvents[0]?.event).toBe('response.created')

    const chat = createSseConverter('openai-completions', 'anthropic-messages')
    const chatOut = chat.push(
      'event: message_start\ndata: {"type":"message_start","message":{"id":"msg-1","model":"claude"}}\n\n'
      + 'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"hi"}}\n\n',
    )
    const [chatEvents] = parseSseIncremental(chatOut)
    expect(chatEvents.length).toBeGreaterThan(0)
    expect(chatEvents.every(event => event.event === undefined)).toBe(true)
    expect(chatOut.startsWith('data: ')).toBe(true)
  })
})

describe('tool and edge-case conversions', () => {
  it('maps Anthropic tools and tool results to OpenAI messages', () => {
    const parsed = parseBody(convertRequestBody('anthropic-messages', 'openai-completions', request('anthropic-messages', {
      messages: [
        { role: 'assistant', content: [{ type: 'tool_use', id: 'call-1', name: 'weather', input: { city: 'Paris' } }] },
        { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'call-1', content: 'sunny' }] },
      ],
      tools: [{ name: 'weather', description: 'get weather', input_schema: { type: 'object', properties: { city: { type: 'string' } } } }],
      tool_choice: { type: 'tool', name: 'weather' },
    }), 'gpt-test'))
    expect(parsed.tools).toEqual([{ type: 'function', function: { name: 'weather', description: 'get weather', parameters: { type: 'object', properties: { city: { type: 'string' } } } } }])
    expect(parsed.tool_choice).toEqual({ type: 'function', function: { name: 'weather' } })
    expect(parsed.messages).toEqual([
      { role: 'assistant', content: null, tool_calls: [{ id: 'call-1', type: 'function', function: { name: 'weather', arguments: '{"city":"Paris"}' } }] },
      { role: 'tool', tool_call_id: 'call-1', content: 'sunny' },
    ])
  })

  it('maps OpenAI tool calls, tool messages, and remote images to Anthropic', () => {
    const parsed = parseBody(convertRequestBody('openai-completions', 'anthropic-messages', request('openai-completions', {
      messages: [
        { role: 'assistant', content: null, tool_calls: [{ id: 'call-2', type: 'function', function: { name: 'lookup', arguments: '{"q":"x"}' } }] },
        { role: 'tool', tool_call_id: 'call-2', content: 'result' },
        { role: 'user', content: [{ type: 'image_url', image_url: { url: 'https://example.com/a.png' } }] },
      ],
    }), 'claude-test'))
    expect(parsed.messages).toEqual([
      { role: 'assistant', content: [{ type: 'tool_use', id: 'call-2', name: 'lookup', input: { q: 'x' } }] },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'call-2', content: 'result' }] },
      { role: 'user', content: [{ type: 'image', source: { type: 'url', url: 'https://example.com/a.png' } }] },
    ])
  })

  it('maps tool calls in non-streaming responses both ways', () => {
    const anthropic = parseBody(convertResponseBody('anthropic-messages', 'openai-completions', Buffer.from(JSON.stringify({
      id: 'chat-1', choices: [{ message: { content: null, tool_calls: [{ id: 'call-3', function: { name: 'lookup', arguments: '{"q":"x"}' } }] }, finish_reason: 'tool_calls' }],
    }))))
    expect(anthropic.content).toEqual([{ type: 'tool_use', id: 'call-3', name: 'lookup', input: { q: 'x' } }])
    const openai = parseBody(convertResponseBody('openai-completions', 'anthropic-messages', Buffer.from(JSON.stringify({
      content: [{ type: 'tool_use', id: 'call-4', name: 'lookup', input: { q: 'x' } }], stop_reason: 'tool_use',
    }))))
    expect(openai.choices).toEqual([{ index: 0, message: { role: 'assistant', content: null, tool_calls: [{ id: 'call-4', type: 'function', function: { name: 'lookup', arguments: '{"q":"x"}' } }] }, finish_reason: 'tool_calls' }])
  })

  it('parses CRLF SSE, comments, and fields without a space', () => {
    expect(parseSseIncremental(': keepalive\r\nevent:message\r\ndata:{"ok":true}\r\n\r\n')).toEqual([
      [{ event: 'message', data: '{"ok":true}' }], '',
    ])
  })
})

/**
 * 命名空间工具的可逆展平是请求转换与响应转换**共享一个内存表**才成立的，
 * 所以必须有一条穿过两个入口（`convertRequestBody` / `convertResponseBody`）的往返用例，
 * 各自单测都过也可能在链路断开时静默失效。
 */
describe('namespace tool flattening round-trip', () => {
  const namespaceRequest = {
    input: 'find the account',
    tools: [
      { type: 'function', name: 'plain', parameters: { type: 'object' } },
      {
        type: 'namespace',
        name: 'crm',
        tools: [{ type: 'function', name: 'lookup', parameters: { type: 'object' }, strict: true }],
      },
    ],
  }

  function flattenRequest(toolNames?: ToolNameRegistry): Record<string, unknown> {
    return parseBody(convertRequestBody('openai-responses', 'openai-completions', request('openai-responses', namespaceRequest), 'upstream-model', toolNames))
  }

  /** 让上游「调用」展平后的第一个工具，并转换回 Responses 响应。 */
  function callFirstTool(toolNames?: ToolNameRegistry): Record<string, unknown> {
    const tools = flattenRequest(toolNames).tools as Array<{ function: { name: string } }>
    return parseBody(convertResponseBody('openai-responses', 'openai-completions', Buffer.from(JSON.stringify({
      id: 'chat_1',
      choices: [{ message: { content: null, tool_calls: [{ id: 'call_1', function: { name: tools[1].function.name, arguments: '{}' } }] }, finish_reason: 'tool_calls' }],
    })), toolNames))
  }

  it('sends a legal flattened name upstream and restores (namespace, name) downstream', () => {
    const result = callFirstTool(new ToolNameRegistry())

    expect(result.output).toEqual([
      { id: 'chat_1_fc_0', type: 'function_call', status: 'completed', call_id: 'call_1', name: 'lookup', namespace: 'crm', arguments: '{}' },
    ])
  })

  it('falls back to the flattened name when the response side has no context', () => {
    // 两边各自新建表时响应侧查不到映射，只能给出展平名（上游协议里它本来就叫这个）
    const result = callFirstTool()

    expect(result.output).toEqual([
      { id: 'chat_1_fc_0', type: 'function_call', status: 'completed', call_id: 'call_1', name: 'crm__lookup', arguments: '{}' },
    ])
  })

  it('restores namespace addressing in the streamed response too', () => {
    const toolNames = new ToolNameRegistry()
    const tools = flattenRequest(toolNames).tools as Array<{ function: { name: string } }>
    const converter = createSseConverter('openai-responses', 'openai-completions', toolNames)
    const upstream = [
      { id: 'chat_1', choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_1', function: { name: tools[1].function.name } }] } }] },
      { choices: [{ delta: {}, finish_reason: 'tool_calls' }], usage: { prompt_tokens: 1, completion_tokens: 1 } },
    ]

    const downstream = upstream
      .map(chunk => converter.push(`data: ${JSON.stringify(chunk)}\n\n`))
      .join('') + converter.flush() + (converter.finish?.() ?? '')

    expect(downstream).toContain('"name":"lookup"')
    expect(downstream).toContain('"namespace":"crm"')
    expect(downstream).not.toContain('crm__lookup')
  })
})

describe('custom tool round-trip', () => {
  const customRequest = {
    input: [
      { type: 'custom_tool_call', call_id: 'call_0', name: 'raw', input: 'first turn' },
      { type: 'custom_tool_call_output', call_id: 'call_0', output: 'seen' },
      { role: 'user', content: 'now do it again' },
    ],
    tools: [{ type: 'custom', name: 'raw', description: 'Free-form', format: { type: 'text' } }],
    tool_choice: { type: 'custom', name: 'raw' },
  }

  it('degrades a custom tool, its history, and its tool_choice to function form', () => {
    const body = parseBody(convertRequestBody(
      'openai-responses', 'openai-completions', request('openai-responses', customRequest), 'upstream-model', new ToolNameRegistry(),
    ))

    // `custom` 工具不在兼容子集里，必须降级；`tool_choice` 跟着改形态，否则指向一个不存在的工具。
    expect(body.tools).toEqual([{
      type: 'function',
      function: {
        name: 'raw',
        description: 'Free-form\n\nThis tool takes free-form text. Put its complete input in the `input` string field, JSON-escaped.',
        parameters: {
          type: 'object',
          properties: { input: { type: 'string', description: 'The complete input for this tool as free-form text.' } },
          required: ['input'],
        },
      },
    }])
    expect(body.tool_choice).toEqual({ type: 'function', function: { name: 'raw' } })
    expect(body.messages).toEqual([
      { role: 'assistant', content: null, tool_calls: [{ id: 'call_0', type: 'function', function: { name: 'raw', arguments: '{"input":"first turn"}' } }] },
      { role: 'tool', tool_call_id: 'call_0', content: 'seen' },
      { role: 'user', content: 'now do it again' },
    ])
  })

  it('restores a degraded function call to a custom_tool_call item', () => {
    const toolNames = new ToolNameRegistry()
    convertRequestBody('openai-responses', 'openai-completions', request('openai-responses', customRequest), 'upstream-model', toolNames)

    const body = parseBody(convertResponseBody('openai-responses', 'openai-completions', Buffer.from(JSON.stringify({
      id: 'chat_2',
      choices: [{
        message: { content: null, tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'raw', arguments: '{"input":"generated"}' } }] },
        finish_reason: 'tool_calls',
      }],
    })), toolNames))

    expect(body.output).toEqual([
      { id: 'chat_2_fc_0', type: 'custom_tool_call', call_id: 'call_1', name: 'raw', input: 'generated' },
    ])
  })

  it('streams a degraded custom tool call back as custom_tool_call_input events', () => {
    const toolNames = new ToolNameRegistry()
    convertRequestBody('openai-responses', 'openai-completions', request('openai-responses', customRequest), 'upstream-model', toolNames)
    const converter = createSseConverter('openai-responses', 'openai-completions', toolNames)
    const upstream = [
      // 名字分片到达时不能急着输出：'ra' 仍可能是 custom 工具名的前缀。
      { id: 'chat_3', choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_1', function: { name: 'ra' } }] } }] },
      { choices: [{ delta: { tool_calls: [{ index: 0, function: { name: 'w', arguments: '{"input":"gener' } }] } }] },
      { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: 'ated"}' } }] } }] },
      { choices: [{ delta: {}, finish_reason: 'tool_calls' }], usage: { prompt_tokens: 1, completion_tokens: 1 } },
    ]

    const downstream = upstream
      .map(chunk => converter.push(`data: ${JSON.stringify(chunk)}\n\n`))
      .join('') + converter.flush() + (converter.finish?.() ?? '')

    expect(downstream).toContain('"type":"custom_tool_call"')
    expect(downstream).toContain('"type":"response.custom_tool_call_input.delta"')
    expect(downstream).toContain('"type":"response.custom_tool_call_input.done"')
    expect(downstream).toContain('"input":"generated"')
    // 上游那段 JSON 参数不能漏给客户端
    expect(downstream).not.toContain('function_call_arguments')
  })

  it('still passes through a native custom tool call from an upstream that supports it', () => {
    const body = parseBody(convertResponseBody('openai-responses', 'openai-completions', Buffer.from(JSON.stringify({
      id: 'chat_4',
      choices: [{
        message: { content: null, tool_calls: [{ id: 'call_1', type: 'custom', custom: { name: 'raw', input: 'generated' } }] },
        finish_reason: 'tool_calls',
      }],
    })), new ToolNameRegistry()))

    expect(body.output).toEqual([
      { id: 'chat_4_fc_0', type: 'custom_tool_call', call_id: 'call_1', name: 'raw', input: 'generated' },
    ])
  })
})
