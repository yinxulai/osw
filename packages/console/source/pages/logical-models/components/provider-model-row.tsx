import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Circle,
  CircleDot,
  Clock,
  ChevronRight,
  GripVertical,
  Trash2,
} from 'lucide-react'
import type { LogicalModelProviderModel, Provider, ProviderHealth, ProviderModelHealth } from '@common/schemas'
import { formatMilliseconds, formatOutputSpeed } from '@common/metrics'
import { resolveProviderModelBadge } from '@common/provider-model-status'
import { Link } from '@taicode/common-web/core'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ProtocolIcons } from '@/components/protocol-icons'
import { Switch } from '@/components/ui/switch'
import { useTranslation, type AppTranslator } from '@/i18n/provider'
import { routePaths } from '@/routing/routes'
import { cn } from '@/lib/utils'
import type { ProviderModelMetrics } from '../lib/model-metrics'
import { useAppearanceSearch } from '@/web/search'

interface ProviderModelRowProps {
  model: LogicalModelProviderModel
  provider?: Provider
  providerHealth?: ProviderHealth
  providerModelHealth?: ProviderModelHealth
  metrics?: ProviderModelMetrics
  mode: 'auto' | 'manual'
  selected: boolean
  cooling: boolean
  /** 该模型此刻在途的请求数；大于 0 时状态位改说「处理中（n）」。 */
  processingCount: number
  dragging: boolean
  dragHandleProps: Record<string, unknown>
  onSelect: () => void
  onToggleEnabled: (enabled: boolean) => void
  onRemove: () => void
}

type HealthSource = 'model' | 'provider-fallback' | 'none'

export interface ProviderModelHealthDisplay {
  source: HealthSource
  consecutiveFailures: number
  lastSuccessTime: number | null
}

function formatRelativeTime(t: AppTranslator, timestamp: number | null | undefined): string {
  if (!timestamp) return '—'
  const difference = Date.now() - timestamp
  if (difference < 60_000) return t('logicalModels.row.secondsAgo', { count: Math.floor(difference / 1000) })
  if (difference < 3_600_000) return t('logicalModels.row.minutesAgo', { count: Math.floor(difference / 60_000) })
  if (difference < 86_400_000) return t('logicalModels.row.hoursAgo', { count: Math.floor(difference / 3_600_000) })
  return t('logicalModels.row.daysAgo', { count: Math.floor(difference / 86_400_000) })
}

function hasHealthSignal(health: ProviderHealth | ProviderModelHealth | undefined): boolean {
  if (!health) return false
  return Boolean(
    health.consecutiveFailures > 0
    || health.lastSuccessTime
    || health.lastFailureTime
    || health.cooldownUntilTime,
  )
}

export function resolveProviderModelHealthDisplay(props: Pick<ProviderModelRowProps, 'providerHealth' | 'providerModelHealth'>): ProviderModelHealthDisplay {
  if (hasHealthSignal(props.providerModelHealth)) {
    return {
      source: 'model',
      consecutiveFailures: props.providerModelHealth?.consecutiveFailures ?? 0,
      lastSuccessTime: props.providerModelHealth?.lastSuccessTime ?? null,
    }
  }

  if (hasHealthSignal(props.providerHealth)) {
    return {
      source: 'provider-fallback',
      consecutiveFailures: props.providerHealth?.consecutiveFailures ?? 0,
      lastSuccessTime: props.providerHealth?.lastSuccessTime ?? null,
    }
  }

  return {
    source: 'none',
    consecutiveFailures: 0,
    lastSuccessTime: null,
  }
}

function ModelHealth(props: Pick<ProviderModelRowProps, 'providerHealth' | 'providerModelHealth'>) {
  const t = useTranslation()
  const healthDisplay = resolveProviderModelHealthDisplay(props)
  const failures = healthDisplay.consecutiveFailures
  const lastSuccessTime = healthDisplay.lastSuccessTime
  const isProviderFallback = healthDisplay.source === 'provider-fallback'

  if (failures > 0) {
    const text = isProviderFallback ? t('logicalModels.row.providerFailures', { count: failures }) : t('logicalModels.row.modelFailures', { count: failures })
    return (
      <span className="inline-flex min-w-0 items-center gap-1 text-text-warning" title={text}>
        <AlertTriangle size={12} className="shrink-0" aria-hidden />
        <span className="truncate">{text}</span>
      </span>
    )
  }
  if (lastSuccessTime) {
    const text = isProviderFallback
      ? t('logicalModels.row.providerLastSuccess', { time: formatRelativeTime(t, lastSuccessTime) })
      : t('logicalModels.row.modelLastSuccess', { time: formatRelativeTime(t, lastSuccessTime) })
    return (
      <span className="inline-flex min-w-0 items-center gap-1 text-text-success" title={text}>
        <CheckCircle2 size={12} className="shrink-0" aria-hidden />
        <span className="truncate">{text}</span>
      </span>
    )
  }
  const noRequests = t('logicalModels.row.noRequests')
  return (
    <span className="inline-flex min-w-0 items-center gap-1" title={noRequests}>
      <Clock size={12} className="shrink-0" aria-hidden />
      <span className="truncate">{noRequests}</span>
    </span>
  )
}

export function ProviderModelRow(props: ProviderModelRowProps) {
  const { model } = props
  const t = useTranslation()
  const appearance = useAppearanceSearch()
  const badge = resolveProviderModelBadge({
    processingCount: props.processingCount,
    modelEnabled: model.modelEnabled,
    enabled: model.enabled,
    cooling: props.cooling,
    selected: props.selected,
  })
  const tps = formatOutputSpeed(props.metrics?.avgTps)
  const ttft = formatMilliseconds(props.metrics?.avgTtftMilliseconds)
  const metricValueClassName = (value: string) => value === '—' ? 'text-text-quaternary' : 'text-text-secondary'

  return (
    <div
      onClick={props.onSelect}
      className={cn(
        'group/row relative grid min-h-14 min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 overflow-hidden border-b border-border/50 border-l-2 border-l-transparent px-3 py-2 last:border-b-0 transition-colors hover:bg-state-base-hover motion-reduce:transition-none',
        props.selected && 'border-l-primary bg-accent',
        props.mode === 'manual' && 'cursor-pointer',
        props.dragging && 'bg-state-base-hover-alt',
      )}
    >
      <div className="flex min-w-0 flex-1 items-start gap-1.5">
        {/* 拖拽/单选轨道常驻 24px：悬浮时只变色，不撑开宽度，文字和指标不会跟着跳。 */}
        <div
          className={cn(
            'flex size-6 shrink-0 items-center justify-center rounded-sm text-text-quaternary outline-none transition-colors motion-reduce:transition-none',
            props.mode === 'auto' && 'cursor-grab touch-none select-none hover:text-text-primary active:cursor-grabbing focus-visible:bg-accent focus-visible:text-text-primary focus-visible:ring-2 focus-visible:ring-state-accent-solid',
            props.mode === 'manual' && 'cursor-pointer',
          )}
          {...(props.mode === 'auto' ? props.dragHandleProps : {})}
          aria-label={props.mode === 'auto' ? t('logicalModels.row.dragAria', { model: model.modelName }) : undefined}
        >
          {props.mode === 'manual' ? (
            props.selected ? <CircleDot size={16} className="text-primary" /> : <Circle size={16} />
          ) : (
            <GripVertical size={16} />
          )}
        </div>
        <div className="@container/metric min-w-0 flex-1">
          <div className="flex min-h-5 min-w-0 items-center system-xs-medium">
            {props.provider ? (
              <Link
                to={routePaths.overviewProvider}
                params={{ providerId: model.providerId }}
                search={{ range: '7d', ...appearance }}
                className="group/provider inline-flex min-w-0 items-center gap-1 rounded-sm text-left outline-none transition-colors focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-state-accent-solid motion-reduce:transition-none"
                title={t('logicalModels.row.viewAnalytics', { provider: props.provider.name })}
                aria-label={t('logicalModels.row.viewAnalytics', { provider: props.provider.name })}
                // 行本身可选/可拖：点击链接不能顺带把行也选中。
                onClick={event => event.stopPropagation()}
              >
                <span className="min-w-0 truncate system-xs-regular text-text-secondary transition-colors group-hover/provider:text-text-primary">{props.provider.name}</span>
                <span className="shrink-0 text-text-quaternary" aria-hidden="true">·</span>
                <span className="min-w-0 truncate font-mono text-text-primary transition-colors group-hover/provider:text-primary">{model.modelName}</span>
                <ChevronRight size={14} aria-hidden="true" className="shrink-0 text-text-quaternary transition-all group-hover/provider:translate-x-0.5 group-hover/provider:text-primary group-focus-visible/provider:text-primary motion-reduce:transition-none" />
              </Link>
            ) : (
              <div className="flex min-w-0 items-center gap-1">
                <div className="min-w-0 truncate text-text-secondary">{t('logicalModels.row.unknownProvider')}</div>
                <span className="shrink-0 text-text-quaternary" aria-hidden="true">·</span>
                <div className="min-w-0 truncate font-mono text-text-primary">{model.modelName}</div>
              </div>
            )}
          </div>
          {/* 指标行与供应商名称同起点：协议、TPS、TTFT 保持固定宽度，最长的健康态在末尾收敛省略，
              避免空间不足时把短指标挤成两行。 */}
          <div className="mt-1 flex min-w-0 flex-nowrap items-center gap-x-1.5 gap-y-1 overflow-hidden system-2xs-regular text-text-tertiary @max-[200px]/metric:flex-wrap">
            <ProtocolIcons endpoints={model.endpoints} />
            <span className="inline-flex shrink-0 items-center gap-1">
              <span className="text-text-tertiary">TPS</span>
              <span className={cn('tabular-nums', metricValueClassName(tps))}>{tps}</span>
            </span>
            <span className="inline-flex shrink-0 items-center gap-1">
              <span className="text-text-tertiary">TTFT</span>
              <span className={cn('tabular-nums', metricValueClassName(ttft))}>{ttft}</span>
            </span>
            {model.modelEnabled
              ? <ModelHealth providerHealth={props.providerHealth} providerModelHealth={props.providerModelHealth} />
              : (
                <span className="inline-flex min-w-0 items-center gap-1 text-text-quaternary" title={t('logicalModels.row.modelDisabledHint')}>
                  <Ban size={12} className="shrink-0" aria-hidden />
                  <span className="truncate">{t('logicalModels.row.modelDisabledHint')}</span>
                </span>
              )}
          </div>
        </div>
      </div>
      {/* 状态徽标与操作层共用右侧一格：列宽由两者中较宽的一个决定，
          悬浮或键盘聚焦操作时徽标淡出、操作原位出现，既不挤压左侧指标，也不会因徽标长度变化而露底。 */}
      <div className="group/actions col-start-2 row-start-1 grid h-full items-center justify-end">
        {/* 徽标口径来自 `@common/provider-model-status`，与托盘面板共用同一份推导：
            「处理中 > 模型停用 > 冷却 > 已选中/待命 > 绑定停用」，两边不可能再各自漂移。 */}
        <Badge
          variant={badge.tone}
          className="pointer-events-none col-start-1 row-start-1 justify-self-end transition-opacity duration-150 group-hover/row:opacity-0 group-focus-within/actions:opacity-0 motion-reduce:transition-none"
        >
          <span
            className={cn(
              'size-1.5 shrink-0 rounded-full bg-current',
              badge.key === 'logicalModels.row.processing' && 'motion-safe:animate-pulse',
            )}
            aria-hidden
          />
          {t(badge.key, badge.count !== undefined ? { count: badge.count } : undefined)}
        </Badge>
        <div className="pointer-events-none relative z-10 col-start-1 row-start-1 flex items-center justify-end gap-1 justify-self-end opacity-0 transition-opacity duration-150 group-hover/row:pointer-events-auto group-hover/row:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100 motion-reduce:transition-none">
          {/* 模型本体被全局停用时，绑定开关置灰：打开的绑定不会被调度（`getAvailableModels`
              要求模型本体也是启用的），所以这里不能只画成「待命」。 */}
          <Switch
            checked={model.enabled}
            disabled={!model.modelEnabled}
            onCheckedChange={props.onToggleEnabled}
            onClick={event => event.stopPropagation()}
            aria-label={model.modelEnabled ? t('logicalModels.row.enabledState', { model: model.modelName }) : t('logicalModels.row.modelDisabledHint')}
            title={model.modelEnabled ? undefined : t('logicalModels.row.modelDisabledHint')}
          />
          <Button variant="ghost" size="icon-sm" onClick={event => { event.stopPropagation(); props.onRemove() }} aria-label={t('logicalModels.row.removeAria', { model: model.modelName })} title={t('logicalModels.row.removeTitle')}><Trash2 size={16} /></Button>
        </div>
      </div>
    </div>
  )
}
