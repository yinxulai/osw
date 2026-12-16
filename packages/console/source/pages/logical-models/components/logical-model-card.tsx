import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import { restrictToParentElement, restrictToVerticalAxis } from '@dnd-kit/modifiers'
import { SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { GripVertical, ListTree, Pencil, Plus, RefreshCw, Target, Trash2 } from 'lucide-react'
import { useMemo } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useTranslation } from '@/i18n/provider'
import { cn } from '@/lib/utils'
import { SortableProviderModel } from './sortable-provider-model'
import { ProviderModelRow } from './provider-model-row'
import { providerModelMetricKey, type ProviderModelMetrics } from '../lib/model-metrics'
import { BUILT_IN_DEFAULT_LOGICAL_MODEL_DESCRIPTION } from '@common/schemas'
import type { LogicalModelProviderModel, Provider, ProviderHealth, ProviderModelHealth } from '@common/schemas'

export type ProviderMap = Record<string, Provider>
export type HealthMap = Record<string, ProviderHealth>
export type ProviderModelHealthMap = Record<string, ProviderModelHealth>

interface LogicalModelCardProps {
  /**
   * 模型 id：卡片标题，也是请求要发的模型名。
   *
   * 这里**不是**数据记录 id —— 那把钥匙是本机的内部主键，不该出现在界面上。
   */
  modelId: string
  /** 逻辑模型的用途说明；空串时以 `—` 占位，避免卡片头高度随数据有无变化。 */
  logicalModelDescription: string
  /** 内建兜底逻辑模型（请求未命中任何其他逻辑模型时的落点）。 */
  builtIn?: boolean
  models: LogicalModelProviderModel[]
  providers: ProviderMap
  health: HealthMap
  providerModelHealth: ProviderModelHealthMap
  modelMetrics: Record<string, ProviderModelMetrics>
  mode: 'auto' | 'manual'
  manualModelId: string
  switchingMode: boolean
  isCooling: (providerId: string, providerModelId: string) => boolean
  onModeChange: (mode: 'auto' | 'manual') => void
  onSelectManualModel: (model: LogicalModelProviderModel) => void
  onToggleEnabled: (model: LogicalModelProviderModel, enabled: boolean) => void
  onDragEnd: (event: DragEndEvent) => void
  onAddModel?: () => void
  onRemoveModel?: (model: LogicalModelProviderModel) => void
  /** 改名称与说明（卡片头上的编辑入口）。 */
  onEdit?: () => void
  /** 删除整个逻辑模型（软删除；内建默认不提供，它是请求的兜底落点）。 */
  onDelete?: () => void
  dragHandleProps?: Record<string, unknown>
  dragging?: boolean
  /** 每个供应商模型此刻在途的请求数；键是供应商模型 id，缺省即 0。 */
  processingCounts: Map<string, number>
}

export function LogicalModelCard(props: LogicalModelCardProps) {
  const {
    modelId,
    logicalModelDescription,
    builtIn,
    models,
    providers,
    health,
    providerModelHealth,
    modelMetrics,
    mode,
    manualModelId,
    switchingMode,
    isCooling,
    onModeChange,
    onSelectManualModel,
    onToggleEnabled,
    onDragEnd,
    onAddModel,
    onRemoveModel,
    onEdit,
    onDelete,
    dragHandleProps,
    dragging,
    processingCounts,
  } = props
  const t = useTranslation()

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const itemIds = useMemo(() => models.map(model => model.id), [models])
  const rows = models.map(model => ({
    model,
    cooling: isCooling(model.providerId, model.id),
    selected: mode === 'manual' && manualModelId === model.id,
  }))
  const coolingCount = rows.filter(row => row.cooling).length

  // 内建默认逻辑模型的说明来自服务端种子。
  // 值恰好等于种子常量时换成目录里的本地化文案；一旦用户改过，就照原样显示用户写的说明。
  const description = builtIn && logicalModelDescription === BUILT_IN_DEFAULT_LOGICAL_MODEL_DESCRIPTION
    ? t('logicalModels.card.builtInDescription')
    : logicalModelDescription

  // 卡片头分两行：上行是身份（名称 + 状态）与调度模式，下行是说明与卡片操作。
  // 左侧留出与模型行一致的 24px 拖拽轨道，标题、说明和模型名沿同一条竖线对齐；
  // 操作常驻在说明行右端，不再靠悬浮让位，避免标签页和标题在浮入时横向跳动。
  const renderHeader = () => (
    <CardHeader className="border-b border-border/50 pb-3">
      <div className="flex w-full items-start gap-1.5">
        <button
          type="button"
          className={cn(
            'flex size-6 shrink-0 cursor-grab touch-none select-none items-center justify-center rounded-sm text-text-quaternary outline-none transition-colors hover:text-text-primary focus-visible:bg-accent focus-visible:text-text-primary focus-visible:ring-2 focus-visible:ring-state-accent-solid active:cursor-grabbing motion-reduce:transition-none',
            dragging && 'text-text-secondary',
          )}
          aria-label={t('logicalModels.card.dragAria', { id: modelId })}
          title={t('logicalModels.card.dragTitle')}
          {...dragHandleProps}
        >
          <GripVertical size={14} />
        </button>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex min-h-8 min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
            <div className="flex min-w-32 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
              <CardTitle className="truncate font-mono" title={modelId}>{modelId}</CardTitle>
              {builtIn && <Badge variant="muted" className="shrink-0">{t('logicalModels.card.builtIn')}</Badge>}
              {coolingCount > 0 && <Badge variant="destructive" className="shrink-0">{t('logicalModels.card.cooling', { count: coolingCount })}</Badge>}
            </div>
            <Tabs className="shrink-0" value={mode} onValueChange={value => onModeChange(value as 'auto' | 'manual')}>
              <TabsList>
                <TabsTrigger value="auto" disabled={switchingMode} className="px-2.5 system-xs-medium"><RefreshCw size={12} className={switchingMode ? 'motion-safe:animate-spin' : undefined} /> {t('logicalModels.card.mode.auto')}</TabsTrigger>
                <TabsTrigger value="manual" disabled={switchingMode} className="px-2.5 system-xs-medium"><Target size={12} /> {t('logicalModels.card.mode.manual')}</TabsTrigger>
              </TabsList>
            </Tabs>
          </div>
          <div className="flex min-h-7 min-w-0 items-center justify-between gap-2">
            <CardDescription className="min-w-0 flex-1 truncate" title={description || undefined}>
              {description || '—'}
            </CardDescription>
            {(onEdit || onDelete) && (
              <div className="flex shrink-0 items-center gap-0.5" data-slot="card-header-actions">
                {onEdit && (
                  <Button variant="ghost" size="icon-sm" className="text-text-tertiary hover:text-text-primary" onClick={onEdit} aria-label={t('logicalModels.card.editAria', { id: modelId })} title={t('logicalModels.card.editTitle')}><Pencil size={16} /></Button>
                )}
                {onDelete && (
                  <Button variant="ghost" size="icon-sm" className="text-text-tertiary hover:text-text-destructive" onClick={onDelete} aria-label={t('logicalModels.card.deleteAria', { id: modelId })} title={t('logicalModels.card.deleteTitle')}><Trash2 size={16} /></Button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </CardHeader>
  )

  const renderProviderModelTable = () => (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={[restrictToVerticalAxis, restrictToParentElement]}
      onDragEnd={event => void onDragEnd(event)}
    >
      <SortableContext items={itemIds} strategy={verticalListSortingStrategy}>
        <div className="overflow-x-auto">
          {rows.map(row => (
            <SortableProviderModel key={row.model.id} id={row.model.id}>
              {(handleProps, dragging) => (
                <ProviderModelRow
                  model={row.model}
                  provider={providers[row.model.providerId]}
                  providerHealth={health[row.model.providerId]}
                  providerModelHealth={providerModelHealth[row.model.id]}
                  metrics={modelMetrics[providerModelMetricKey(row.model.providerId, row.model.id)]}
                  mode={mode}
                  selected={row.selected}
                  cooling={row.cooling}
                  processingCount={processingCounts.get(row.model.id) ?? 0}
                  dragging={dragging}
                  dragHandleProps={handleProps}
                  onSelect={() => void onSelectManualModel(row.model)}
                  onToggleEnabled={enabled => void onToggleEnabled(row.model, enabled)}
                  onRemove={() => onRemoveModel?.(row.model)}
                />
              )}
            </SortableProviderModel>
          ))}
        </div>
      </SortableContext>
    </DndContext>
  )

  // 空状态不再挂「添加模型」按钮：非空时那一格落在列表末尾，空着时当然不能在卡片头再来一个。
  const renderEmptyState = () => (
    <EmptyState
      embedded
      icon={ListTree}
      title={t('logicalModels.card.empty.title')}
      description={t('logicalModels.card.empty.description')}
      className="border-0 py-8"
    />
  )

  const renderContent = () => {
    if (models.length === 0) return renderEmptyState()
    return renderProviderModelTable()
  }

  return (
    // 卡片内容整块通栏（列表、空状态、末尾的「添加模型」都贴到左右边缘），只有卡片头靠 Card
    // 的内边距与上边缘留白；所以**下内边距要去掉**，否则最后一行下面会多出一条 16px 的卡底色空带——
    // 那条空带既没有发丝线收尾，也不属于任何一行，看着就像列表没铺满（用户原话：
    // 「下面都没挨着边，还留着一块空白」）。去掉后最后一行直接与卡片下边缘齐平，
    // 浮入底色也能一路铺到圆角处（Card 自带 overflow-hidden，会被圆角裁掉）。
    <Card
      size="sm"
      className={cn('group relative overflow-hidden pb-0', dragging && 'bg-accent')}
    >
      {renderHeader()}
      <CardContent className="p-0">
        {renderContent()}
        {/*
          「添加模型」不是这张卡的头等操作，而是**这一列的下一行**：和上面的模型行同宽、
          同一个左内边距、同样靠浮入底色和文字变深表示可点，读下来就是列表末尾多了一行。

          所以它不做成虚线框：模型行本身没有边框，只用发丝线分格，一个描了边、带圆角、
          又往里缩了 8px 的空盒子会立刻变成第三种形状（用户原话：「太大了，不适合这个
          模型队列的尺寸和设计」）——它像把路由规则里的「再加一条」整块搬了过来，而那一处
          的条件行本来就是盒子，虚线才成网格。这里也不需要那么高：模型行有两行（名称 + 指标）
          才要 56px，这一格只有一句话，36px 就够，轻一点才像「操作」而不是「数据」。

          它落在滚动区之外并自带一条上发丝线：列表是可滚动的，最后一行常常被截半，
          没有这条线就看不出「下面这一行不属于列表」。
        */}
        {onAddModel && (
          <button
            type="button"
            className="flex h-9 w-full items-center gap-1.5 border-t border-border/50 px-3 text-left text-text-tertiary outline-none transition-colors hover:bg-state-base-hover hover:text-text-primary focus-visible:bg-state-base-hover focus-visible:text-text-primary focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-state-accent-solid motion-reduce:transition-none"
            onClick={onAddModel}
          >
            <span className="flex size-6 shrink-0 items-center justify-center">
              <Plus className="size-3.5" aria-hidden />
            </span>
            <span className="system-xs-medium">{t('logicalModels.card.addModel')}</span>
          </button>
        )}
      </CardContent>
    </Card>
  )
}
