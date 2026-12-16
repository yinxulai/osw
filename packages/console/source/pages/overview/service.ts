import { useQuery } from '@tanstack/react-query'
import { analyticsApi } from '@/api/observability'
import { unwrap } from '@/api/unwrap'
import type { AnalyticsWindow } from '@common/schemas'
import { isLiveAnalyticsWindow } from '@/lib/calendar-day'

function refetchInterval(window: AnalyticsWindow): number | false {
  return isLiveAnalyticsWindow(window) ? 15_000 : false
}

export function useOverviewService(window: AnalyticsWindow) {
  const query = useQuery({
    queryKey: ['analytics', window.sinceMs, window.untilMs],
    queryFn: () => unwrap(analyticsApi.summary(window)),
    refetchInterval: refetchInterval(window),
  })
  return {
    data: query.data ?? null,
    loading: query.isPending,
    refreshing: query.isFetching && !query.isPending,
    error: !query.data && query.error instanceof Error ? query.error.message : null,
    refresh: query.refetch,
  }
}

export function useProviderAnalyticsDetail(providerId: string | null, window: AnalyticsWindow) {
  const query = useQuery({
    queryKey: ['analytics', 'provider-detail', providerId, window.sinceMs, window.untilMs],
    queryFn: () => unwrap(analyticsApi.providerDetail(providerId!, window)),
    enabled: Boolean(providerId),
    refetchInterval: refetchInterval(window),
  })
  return {
    data: query.data ?? null,
    loading: query.isPending,
    refreshing: query.isFetching && !query.isPending,
    error: !query.data && query.error instanceof Error ? query.error.message : null,
    refresh: query.refetch,
  }
}
