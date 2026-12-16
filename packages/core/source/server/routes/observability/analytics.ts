import { z } from 'zod'
import { isValidAnalyticsWindow } from '@common/analytics-buckets'
import { AnalyticsRangeSchema } from '@common/schemas'
import { observabilityService } from '../../services/observability'
import { routeGroup } from '../define'

const AnalyticsWindowRequestFields = {
  range: AnalyticsRangeSchema.optional(),
  sinceMs: z.number().int().refine(Number.isSafeInteger, {
    message: 'sinceMs must be a safe integer',
  }).optional(),
  untilMs: z.number().int().refine(Number.isSafeInteger, {
    message: 'untilMs must be a safe integer',
  }).optional(),
}

interface AnalyticsWindowRequestValue {
  range?: unknown
  sinceMs?: number
  untilMs?: number
}

function validateWindowRequest(value: AnalyticsWindowRequestValue, context: z.RefinementCtx): void {
  const hasSince = value.sinceMs !== undefined
  const hasUntil = value.untilMs !== undefined
  if (hasSince !== hasUntil) {
    context.addIssue({
      code: 'custom',
      message: 'sinceMs and untilMs must be provided together',
      path: [hasSince ? 'untilMs' : 'sinceMs'],
    })
    return
  }
  if (value.range !== undefined && hasSince) {
    context.addIssue({
      code: 'custom',
      message: 'Provide either range or sinceMs/untilMs, not both',
      path: ['range'],
    })
    return
  }
  if (hasSince && !isValidAnalyticsWindow({ sinceMs: value.sinceMs!, untilMs: value.untilMs! })) {
    context.addIssue({
      code: 'custom',
      message: 'Analytics window must cover between 1 and 366 local calendar days',
      path: ['sinceMs'],
    })
  }
}

const AnalyticsSummaryRequestSchema = z.object({
  ...AnalyticsWindowRequestFields,
}).superRefine(validateWindowRequest)
const ProviderAnalyticsRequestSchema = z.object({
  providerId: z.string().trim().min(1),
  ...AnalyticsWindowRequestFields,
}).superRefine(validateWindowRequest)

export const analyticsRoutes = routeGroup([observabilityService] as const)
  .post('/api/analytics/summary', AnalyticsSummaryRequestSchema, (input, context) => (
    context.services.observability.getAnalyticsSummary(input)
  ))
  .post('/api/analytics/provider-detail', ProviderAnalyticsRequestSchema, (input, context) => (
    context.services.observability.getProviderAnalyticsDetail(input)
  ))
