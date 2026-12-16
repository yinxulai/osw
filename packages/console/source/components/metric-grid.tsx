import type { ComponentType, ReactNode } from 'react'
import type { LucideProps } from 'lucide-react'
import { InfoHint } from '@/components/info-hint'
import { cn } from '@/lib/utils'

export interface MetricItem {
  label: string
  value: ReactNode
  Icon?: ComponentType<LucideProps>
  /**
   * 口径说明：这个数是怎么算出来的。压在标签右侧的 info 图标上，不占卡片正文
   * ——指标卡只有「标签 + 数值」两行，解释活在悬停里。
   */
  info?: string
}

interface MetricGridProps {
  items: MetricItem[]
  className?: string
}

export function MetricGrid(props: MetricGridProps) {
  return (
    <div className={cn('grid grid-cols-2 gap-2 sm:grid-cols-4', props.className)}>
      {props.items.map(item => (
        <div key={item.label} className="min-w-0 rounded-lg border border-module-border bg-card p-3 shadow-card">
          <div className="@container/metric flex min-w-0 items-center gap-3">
            {item.Icon && (
              <span className="hidden size-8 shrink-0 items-center justify-center rounded-md bg-inset text-text-tertiary @min-[176px]/metric:flex">
                <item.Icon size={16} aria-hidden />
              </span>
            )}
            <div className="min-w-0 flex-1">
              <div className="mb-1 flex min-w-0 items-center gap-1 system-xs-medium text-text-secondary">
                <span className="min-w-0 truncate" title={item.label}>{item.label}</span>
                {item.info && <InfoHint text={item.info} />}
              </div>
              <div className="system-xl-semibold tabular-nums text-text-primary">{item.value}</div>
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}
