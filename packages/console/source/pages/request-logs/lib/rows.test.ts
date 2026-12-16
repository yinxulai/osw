import { describe, expect, it } from 'vitest'
import type { LiveRequest, RequestLogEntry } from '@common/schemas'
import { buildRequestLogRows, shouldUseLiveRow } from './rows'

function live(overrides: Partial<LiveRequest> = {}): LiveRequest {
  return {
    id: 'req_x',
    status: 'pending',
    phase: 'streaming',
    logicalModelId: 'model_default',
    clientProtocol: 'openai-responses',
    transport: 'http-stream',
    method: 'POST',
    path: '/v1/responses',
    startedAt: 1_000,
    updatedAt: 1_100,
    endedAt: null,
    candidates: [],
    attempts: [],
    events: [],
    ...overrides,
  }
}

function log(overrides: Partial<RequestLogEntry> = {}): RequestLogEntry {
  return {
    id: 'req_x',
    logicalModelId: 'model_default',
    clientProtocol: 'openai-responses',
    transport: 'http-stream',
    status: 'pending',
    totalDurationMilliseconds: 0,
    totalTokens: null,
    inputTokens: null,
    outputTokens: null,
    reasoningTokens: null,
    cachedInputTokens: null,
    cacheCreationInputTokens: null,
    rawUsage: null,
    ttftMilliseconds: null,
    createdTime: 1_000,
    attempts: [],
    ...overrides,
  }
}

describe('shouldUseLiveRow', () => {
  it('uses the log view when the ledger has never heard of the request', () => {
    expect(shouldUseLiveRow(undefined)).toBe(false)
  })

  it('uses the live view while the request is still running', () => {
    expect(shouldUseLiveRow(live())).toBe(true)
  })

  it('hands the row back to the log view as soon as the ledger settles', () => {
    expect(shouldUseLiveRow(live({ status: 'success', endedAt: 2_000 }))).toBe(false)
    expect(shouldUseLiveRow(live({ status: 'failed', endedAt: 2_000 }))).toBe(false)
  })
})

describe('buildRequestLogRows', () => {
  it('renders a row from the ledger while the request is still running', () => {
    const rows = buildRequestLogRows({ logs: [log()], liveRequests: [live()], injectLive: false })

    expect(rows).toHaveLength(1)
    expect(rows[0]?.kind).toBe('execution')
  })

  it('hands the row back to the log view immediately when the ledger settles', () => {
    const rows = buildRequestLogRows({
      logs: [log({ status: 'success' })],
      liveRequests: [live({ status: 'success', phase: 'settled', endedAt: 2_000 })],
      injectLive: false,
    })

    expect(rows[0]?.kind).toBe('log')
  })

  it('does not stay on the live view just because the database row still says pending', () => {
    const rows = buildRequestLogRows({
      logs: [log({ status: 'pending' })],
      liveRequests: [live({ status: 'success', phase: 'settled', endedAt: 2_000 })],
      injectLive: false,
    })

    expect(rows[0]?.kind).toBe('log')
  })

  it('leaves rows alone when the ledger has never heard of them', () => {
    const rows = buildRequestLogRows({
      logs: [log({ id: 'req_old', status: 'success' })],
      liveRequests: [live({ id: 'req_new' })],
      injectLive: false,
    })

    expect(rows).toHaveLength(1)
    expect(rows[0]?.kind).toBe('log')
  })

  it('prepends in-flight requests that have no row on this page', () => {
    const rows = buildRequestLogRows({
      logs: [log({ id: 'req_old', status: 'success' })],
      liveRequests: [live({ id: 'req_new' })],
      injectLive: true,
    })

    expect(rows.map(row => row.kind)).toEqual(['execution', 'log'])
    expect(rows[0]?.kind === 'execution' && rows[0].live.id).toBe('req_new')
  })

  it('does not invent rows while a filter or a later page is in effect', () => {
    const rows = buildRequestLogRows({
      logs: [log({ id: 'req_old', status: 'success' })],
      liveRequests: [live({ id: 'req_new' })],
      injectLive: false,
    })

    expect(rows).toHaveLength(1)
    expect(rows[0]?.kind).toBe('log')
  })

  it('never shows the same request twice', () => {
    const rows = buildRequestLogRows({
      logs: [log({ id: 'req_x' })],
      liveRequests: [live({ id: 'req_x' })],
      injectLive: true,
    })

    expect(rows).toHaveLength(1)
  })

  it('does not inject a settled request that is not on this page', () => {
    const rows = buildRequestLogRows({
      logs: [],
      liveRequests: [live({ id: 'req_done', status: 'failed', phase: 'settled', endedAt: 2_000 })],
      injectLive: true,
    })

    expect(rows).toEqual([])
  })
})
