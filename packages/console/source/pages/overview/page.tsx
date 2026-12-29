import { useState } from 'react'
import { ReceiptText, RefreshCw } from 'lucide-react'
import { useCore, type WebSearchUpdate } from '@taicode/common-web/core'
import { AsyncState } from '@/components/async-state'
import { DateRangePicker, type DateRangeValue } from '@/components/date-range-picker'
import { Button } from '@/components/ui/button'
import { PageContent, PageHeader, PageLayout } from '@/components/layout'
import { useTranslation } from '@/i18n/provider'
import { cn } from '@/lib/utils'
import {
  ANALYTICS_MAX_RANGE_DAYS,
  analyticsWindowToDateRange,
  localDateRangeToAnalyticsWindow,
} from '@/lib/calendar-day'
import { routePaths } from '@/routing/routes'
import { analyticsWindowToOverviewSearch, overviewSearchToAnalyticsWindow } from '@/routing/overview-search'
import { useAppearanceSearch, type OverviewPageSearch } from '@/web/search'
import { useOverviewService, useProviderAnalyticsDetail } from './service'
import { OverviewBillDialog } from './components/overview-bill-dialog'
import { OverviewDashboard } from './components/overview-dashboard'
import { OverviewProviderSkeleton, OverviewSkeleton } from './components/overview-skeleton'
import { ProviderDetail } from './components/provider-detail'
import type { UsageDistributionMode } from './components/usage-distribution'
import { useBillReceipt } from './hooks/use-bill-receipt'
import { useOverviewBillContent } from './hooks/use-overview-bill-content'

interface OverviewPageProps {
  search: OverviewPageSearch
  params: { providerId?: string }
  updateSearch: WebSearchUpdate<OverviewPageSearch>
}

/**
 * 索引页与供应商下钻页共用同一个组件：两者的 search schema 都是 `overviewSearch`。
 * `search` / `params` / `updateSearch` 由路由内核注入，切范围时保留当前层级与外观参数。
 */
export function OverviewPage(props: OverviewPageProps) {
  const { search, params, updateSearch } = props
  const window = overviewSearchToAnalyticsWindow(search)
  const dateRange = analyticsWindowToDateRange(window)
  const rangeSearch = search.range ? { range: search.range } : { from: search.from, to: search.to }
  const { providerId } = params
  const { router } = useCore()
  const appearance = useAppearanceSearch()
  const { data, loading, refreshing, error, refresh } = useOverviewService(window)
  const providerDetail = useProviderAnalyticsDetail(providerId ?? null, window)
  const t = useTranslation()
  // 「用量分布」的画法记在页面这一层，而不是那张卡片里：切 range 时数据未到会先走骨架，
  // 卡片本身会被卸载，状态留在里面会被打回默认值（用户切到柱状图再换范围就丢了）。
  const [distributionMode, setDistributionMode] = useState<UsageDistributionMode>('bars')
  const [billOpen, setBillOpen] = useState(false)
  const receipt = useBillReceipt({ open: billOpen, window })
  const selectedProviderName = providerDetail.data?.summary.providerName
    ?? data?.providerStats.find(provider => provider.providerId === providerId)?.providerName

  const { statusLabel: billStatusLabel, contentProps: billContentProps } = useOverviewBillContent({
    providerId,
    window,
    data,
    providerDetail: providerDetail.data,
    selectedProviderName,
    receipt,
  })

  function applyDateRange(next: DateRangeValue) {
    if (next.from === null || next.to === null) return
    const nextWindow = localDateRangeToAnalyticsWindow(next.from, next.to)
    if (!nextWindow) return
    const nextSearch = analyticsWindowToOverviewSearch(nextWindow)
    // `range` 与 `from`/`to` 互斥：common-web 的 updateSearch 是浅合并，
    // 切换到另一组写法时必须显式清掉旧的一组，避免拼出「既有 range 又有 from/to」的非法地址。
    updateSearch(nextSearch.range
      ? { range: nextSearch.range, from: undefined, to: undefined }
      : { range: undefined, from: nextSearch.from, to: nextSearch.to })
  }

  const renderProviderBody = () => (
    <AsyncState
      loading={providerDetail.loading || (!providerDetail.data && !providerDetail.error)}
      error={providerDetail.error ? `${t('overview.providerError.description')}\n${providerDetail.error}` : null}
      errorTitle={t('overview.providerError.title')}
      onRetry={() => void providerDetail.refresh()}
      loadingFallback={<OverviewProviderSkeleton />}
    >
      {providerDetail.data ? <ProviderDetail detail={providerDetail.data} /> : null}
    </AsyncState>
  )

  const renderDashboardBody = () => (
    <AsyncState
      loading={loading}
      error={error ? `${t('overview.error.description')}\n${error}` : null}
      errorTitle={t('overview.error.title')}
      onRetry={() => void refresh()}
      loadingFallback={<OverviewSkeleton mode={distributionMode} />}
    >
      {data ? (
        <OverviewDashboard
          data={data}
          distributionMode={distributionMode}
          onDistributionModeChange={setDistributionMode}
          onSelectProvider={provider => void router.navigate(routePaths.overviewProvider, {
            params: { providerId: provider.providerId },
            search: { ...rangeSearch, ...appearance },
          })}
        />
      ) : null}
    </AsyncState>
  )

  const activeRefreshing = providerId ? providerDetail.refreshing : refreshing
  const refreshActiveView = () => providerId ? providerDetail.refresh() : refresh()

  return (
    <PageLayout>
      <PageHeader
        title={providerId ? t('overview.provider.title', { provider: selectedProviderName ?? t('overview.provider.unknown') }) : t('overview.title')}
        description={providerId ? t('overview.provider.description') : t('overview.description')}
        breadcrumb={providerId ? selectedProviderName ?? t('overview.provider.unknown') : undefined}
        actions={(
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={() => setBillOpen(true)}>
              <ReceiptText size={13} />
              {t('overview.bill.action')}
            </Button>
            <DateRangePicker
              value={dateRange}
              onChange={applyDateRange}
              label={t('overview.range.label')}
              className="w-60"
              maxDays={ANALYTICS_MAX_RANGE_DAYS}
              allowClear={false}
            />
            <Button variant="outline" size="icon" title={t('overview.refresh')} aria-label={t('overview.refresh')} disabled={activeRefreshing} onClick={() => void refreshActiveView()}>
              <RefreshCw size={14} className={cn(activeRefreshing && 'animate-spin')} />
            </Button>
          </div>
        )}
      />
      <PageContent>
        {providerId ? renderProviderBody() : renderDashboardBody()}
        <OverviewBillDialog
          open={billOpen}
          onClose={() => setBillOpen(false)}
          receipt={receipt}
          statusLabel={billStatusLabel}
          contentProps={billContentProps}
        />
      </PageContent>
    </PageLayout>
  )
}
