import type { ServerResponse } from 'node:http'
import { resolveAnalyticsBuckets, resolveAnalyticsRangeWindow } from '@common/analytics-buckets'
import { averageOutputTokensPerCall, cacheHitRate, tokensPerSecondFromTotals } from '@common/metrics'
import type {
  AnalyticsRange,
  AnalyticsSummary,
  AnalyticsWindow,
  LogScope,
  ModelStat,
  ProviderAnalyticsDetail,
  RequestAttempt,
  RequestLog,
  RequestLogEntry,
  RequestStatus,
} from '@common/schemas'
import { AppError } from '@server/errors'
import { createAnalyticsStore, type ModelStat as DatabaseModelStat } from '@server/database/analytics-store'
import { createRequestLogStore } from '@server/database/request-log-store'
import { createRuntimeLogStore } from '@server/database/runtime-log-store'
import { attachLiveMetricsStream } from '@server/management/infrastructure/live-metrics-stream'
import { attachLiveRequestStream } from '@server/management/infrastructure/live-request-stream'
import { databaseStore } from '../stores/database'
import { defineService } from '../units'
import { relationsService } from './relations'

interface AnalyticsRequest {
  range?: AnalyticsRange
  sinceMs?: number
  untilMs?: number
}

interface ProviderAnalyticsRequest extends AnalyticsRequest {
  providerId: string
}

interface RequestLogPageRequest {
  limit?: number
  offset?: number
  providerId?: string
  providerModelId?: string
  logicalModelId?: string
  clientProtocol?: string
  status?: RequestStatus
  createdTimeFrom?: number
  createdTimeTo?: number
}

interface LogsPageRequest {
  limit?: number
  offset?: number
  level?: 'log' | 'warn' | 'error' | 'info' | 'debug'
  scope?: LogScope
  query?: string
}

interface PruneRequestLogsInput {
  requestLogRetentionDays?: number
  contentRetentionDays?: number
}

function resolveRequestedWindow(input: AnalyticsRequest): AnalyticsWindow {
  if (input.sinceMs !== undefined && input.untilMs !== undefined) {
    return { sinceMs: input.sinceMs, untilMs: input.untilMs }
  }
  return resolveAnalyticsRangeWindow(input.range ?? '7d')
}

function mapRequestLogEntry(log: RequestLog, attempts: RequestAttempt[]): RequestLogEntry {
  return {
    id: log.id,
    logicalModelId: log.logicalModelId,
    clientProtocol: log.clientProtocol,
    transport: log.transport,
    status: log.status,
    totalDurationMilliseconds: log.totalDurationMilliseconds,
    totalTokens: log.totalTokens,
    inputTokens: log.inputTokens,
    outputTokens: log.outputTokens,
    reasoningTokens: log.reasoningTokens ?? null,
    cachedInputTokens: log.cachedInputTokens,
    cacheCreationInputTokens: log.cacheCreationInputTokens,
    rawUsage: log.rawUsage,
    ttftMilliseconds: log.ttftMilliseconds,
    createdTime: log.createdTime,
    attempts: attempts.map(attempt => ({
      id: attempt.id,
      attemptIndex: attempt.attemptIndex,
      status: attempt.status,
      providerId: attempt.providerId,
      providerName: attempt.providerName,
      providerModelId: attempt.providerModelId,
      providerModelName: attempt.providerModelName,
      upstreamProtocol: attempt.upstreamProtocol,
      upstreamRequestId: attempt.upstreamRequestId,
      url: attempt.url,
      httpStatus: attempt.httpStatus,
      retryable: attempt.retryable,
      upstreamTransport: attempt.upstreamTransport,
      ttftMilliseconds: attempt.ttftMilliseconds,
      requestRewriteRuleIds: attempt.requestRewriteRuleIds,
      responseRewriteRuleIds: attempt.responseRewriteRuleIds,
      errorCode: attempt.errorCode,
      errorMessage: attempt.errorMessage,
      durationMilliseconds: attempt.durationMilliseconds,
      createdTime: attempt.createdTime,
    })),
  }
}

function mapModelStat(model: DatabaseModelStat): ModelStat {
  return {
    providerModelId: model.providerModelId,
    providerModelName: model.providerModelName,
    providerId: model.providerId,
    providerName: model.providerName,
    attempts: model.attempts,
    success: model.success,
    avgTtftMs: model.avgTtftMs,
    avgTps: tokensPerSecondFromTotals(model.speedOutputTokens, model.speedDurationMs),
    successRate: model.attempts > 0 ? model.success / model.attempts : 0,
    avgOutputTokens: averageOutputTokensPerCall(model.outputTokens, model.success),
    cacheHitRate: cacheHitRate(model.cachedInputTokens, model.inputTokens),
    outputTokens: model.outputTokens,
    inputTokens: model.inputTokens,
    cachedInputTokens: model.cachedInputTokens,
  }
}

/** Logs, analytics, request logs, and live streams over injected data stores. */
export const observabilityService = defineService({
  name: 'observability',
  uses: [databaseStore, relationsService] as const,
  create: context => {
    const database = context.stores.database.data
    const analytics = createAnalyticsStore(database)
    const requestLogs = createRequestLogStore(database)
    const runtimeLogs = createRuntimeLogStore(database)
    const relations = context.services.relations

    async function getAnalyticsSummary(input: AnalyticsRequest): Promise<AnalyticsSummary> {
      const buckets = resolveAnalyticsBuckets(resolveRequestedWindow(input))
      const [trend, heat, summary, providerStats, modelStats, latencyDistribution, failureReasons, sourceStats] = await Promise.all([
        analytics.getUsageTrend(buckets),
        analytics.getUsageHeat(buckets),
        analytics.getStatsSummary(buckets),
        analytics.getProviderStats(buckets),
        analytics.getModelStats(buckets, 200),
        analytics.getLatencyDistribution(buckets, buckets.latencyTargetBins),
        analytics.getFailureReasons(buckets),
        analytics.getRequestSourceStats(buckets),
      ])

      const totalProviderAttempts = providerStats.reduce((total, provider) => total + provider.attempts, 0)
      const latencySamples = latencyDistribution.reduce((total, bucket) => total + bucket.count, 0)
      return {
        sinceMs: buckets.sinceMs,
        untilMs: buckets.untilMs,
        summary,
        trendIntervalMs: buckets.trendIntervalMs,
        heatIntervalMs: buckets.heatIntervalMs,
        trend,
        heat,
        providerStats: providerStats.map(provider => ({
          ...provider,
          percent: totalProviderAttempts > 0
            ? Math.round((provider.attempts / totalProviderAttempts) * 100)
            : 0,
        })),
        modelStats: modelStats.map(mapModelStat),
        latencyDistribution: latencyDistribution.map(bucket => ({
          ...bucket,
          percent: latencySamples > 0 ? Math.round((bucket.count / latencySamples) * 100) : 0,
        })),
        failureReasons: failureReasons.map(reason => ({
          ...reason,
          percent: summary.failedCount > 0 ? Math.round((reason.count / summary.failedCount) * 100) : 0,
        })),
        sourceStats,
      }
    }

    async function getProviderAnalyticsDetail(input: ProviderAnalyticsRequest): Promise<ProviderAnalyticsDetail> {
      const buckets = resolveAnalyticsBuckets(resolveRequestedWindow(input))
      const provider = await analytics.getProviderStat(input.providerId, buckets)
      if (!provider) {
        throw new AppError(
          'RESOURCE_NOT_FOUND',
          404,
          `No provider statistics in the requested time range: ${input.providerId}`,
          { details: { providerId: input.providerId } },
        )
      }
      const [trend, modelStats, latencyDistribution, failureReasons] = await Promise.all([
        analytics.getProviderAnalyticsTrend(input.providerId, buckets),
        analytics.getModelStats(buckets, 200, input.providerId),
        analytics.getLatencyDistribution(buckets, buckets.latencyTargetBins, input.providerId),
        analytics.getFailureReasons(buckets, input.providerId),
      ])
      const latencySamples = latencyDistribution.reduce((total, bucket) => total + bucket.count, 0)
      const failureSamples = failureReasons.reduce((total, reason) => total + reason.count, 0)
      return {
        sinceMs: buckets.sinceMs,
        untilMs: buckets.untilMs,
        summary: {
          ...provider,
          successRate: provider.attempts > 0 ? provider.success / provider.attempts : 0,
          totalTokens: trend.totalTokens,
        },
        trendIntervalMs: buckets.trendIntervalMs,
        requestTrend: trend.requestTrend,
        tokenTrend: trend.tokenTrend,
        models: modelStats.map(mapModelStat),
        latencyDistribution: latencyDistribution.map(bucket => ({
          ...bucket,
          percent: latencySamples > 0 ? Math.round((bucket.count / latencySamples) * 100) : 0,
        })),
        failureReasons: failureReasons.map(reason => ({
          ...reason,
          percent: failureSamples > 0 ? Math.round((reason.count / failureSamples) * 100) : 0,
        })),
      }
    }

    async function listLogsPage(input: LogsPageRequest) {
      const pageSize = input.limit ?? 100
      const normalizedQuery = input.query?.trim() || undefined
      return runtimeLogs.listRuntimeLogsPaged(pageSize, input.offset ?? 0, {
        level: input.level,
        scope: input.scope,
        query: normalizedQuery,
      })
    }

    function exportLogs(): string {
      return runtimeLogs.listAllRuntimeLogs()
        .map(entry => `[${new Date(entry.timestamp).toISOString()}] [${entry.level.toUpperCase()}] [${entry.scope}] ${entry.message}`)
        .join('\n')
    }

    async function listRequestLogsPage(input: RequestLogPageRequest) {
      const filter = {
        providerId: input.providerId,
        providerModelId: input.providerModelId,
        logicalModelId: input.logicalModelId,
        clientProtocol: input.clientProtocol,
        status: input.status,
        createdTimeFrom: input.createdTimeFrom,
        createdTimeTo: input.createdTimeTo,
      }
      const [logs, total] = await Promise.all([
        requestLogs.listRequestLogs(input.limit ?? 50, input.offset ?? 0, filter),
        requestLogs.countRequestLogs(filter),
      ])
      const attempts = await requestLogs.listAttemptsByRequests(logs.map(log => log.id))
      const attemptsByRequest = new Map<string, RequestAttempt[]>()
      for (const attempt of attempts) {
        const group = attemptsByRequest.get(attempt.requestId)
        if (group) group.push(attempt)
        else attemptsByRequest.set(attempt.requestId, [attempt])
      }
      return {
        logs: logs.map(log => mapRequestLogEntry(log, attemptsByRequest.get(log.id) ?? [])),
        total,
      }
    }

    async function getRequestLogDetail(id: string) {
      const log = await requestLogs.getRequestLog(id)
      if (!log) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, `Request log not found: ${id}`, {
          details: { requestId: id },
        })
      }
      const [attempts, contents, attemptContents] = await Promise.all([
        requestLogs.listAttemptsByRequest(id),
        requestLogs.listRequestContentSummaries(id),
        requestLogs.listAttemptContentSummaries(id),
      ])
      const entry = mapRequestLogEntry(log, attempts)
      const ruleIds = [...new Set(entry.attempts.flatMap(attempt => [
        ...attempt.requestRewriteRuleIds,
        ...attempt.responseRewriteRuleIds,
      ]))]
      const requestRewriteRules = (await relations.listRequestRewriteRulesByIds(ruleIds))
        .map(rule => ({ id: rule.id, name: rule.name }))
      return { ...entry, contents, attemptContents, requestRewriteRules }
    }

    async function getRequestLogBodies(id: string) {
      const [contents, attemptContents] = await Promise.all([
        requestLogs.listRequestContents(id),
        requestLogs.listAttemptContents(id),
      ])
      return { contents, attemptContents }
    }

    async function pruneRequestLogs(input: PruneRequestLogsInput) {
      const deletedLogs = await requestLogs.pruneRequestLogsBefore(input.requestLogRetentionDays ?? 0)
      const deletedContents = await requestLogs.pruneRequestContentsBefore(input.contentRetentionDays ?? 0)
      return { deletedLogs, deletedContents }
    }

    async function streamNdjson(response: ServerResponse, attach: (response: ServerResponse) => () => void) {
      response.statusCode = 200
      response.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8')
      response.setHeader('Cache-Control', 'no-store, no-transform')
      const detach = attach(response)
      await new Promise<void>(resolve => {
        response.once('close', resolve)
      })
      detach()
    }

    return {
      getAnalyticsSummary,
      getProviderAnalyticsDetail,
      listLogsPage,
      exportLogs,
      clearLogs: async () => {
        runtimeLogs.clearRuntimeLogs()
        return { cleared: true }
      },
      listRequestLogsPage,
      getRequestLogDetail,
      getRequestLogBodies,
      pruneRequestLogs,
      streamLiveRequests: (response: ServerResponse) => streamNdjson(response, attachLiveRequestStream),
      streamLiveMetrics: (response: ServerResponse) => streamNdjson(response, attachLiveMetricsStream),
    }
  },
})
