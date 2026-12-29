import * as React from 'react'
import { Braces, Check, ChevronDown, ChevronRight, Code, Copy, Download, LoaderCircle, Route, ScrollText, Terminal } from 'lucide-react'
import { Link } from '@taicode/common-web/core'
import { useQueryClient } from '@tanstack/react-query'
import { resolveProxyOrigin } from '@common/proxy-origin'
import { cacheHitRate, failoverDurationOf, firstTokenShareOf, formatMilliseconds, formatOutputSpeed, requestOutputTokensPerSecond, requestTotalDurationMilliseconds, servingAttemptOf } from '@common/metrics'
import type {
  RequestContentSummary,
  RequestLogDetail,
  RequestLogEntry,
  RequestLogEntryAttempt,
  TransportKind,
} from '@common/schemas'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DeletedTag } from '@/components/deleted-tag'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useToast } from '@/components/ui/toast'
import { useProxyStatus } from '@/data/proxy'
import { useLocale, useTranslation, type AppTranslator } from '@/i18n/provider'
import { formatPercent } from '@/lib/format-percent'
import { cn } from '@/lib/utils'
import { routePaths } from '@/routing/routes'
import { fetchRequestLogBodies } from '../queries'
import { buildCurl } from '../lib/build-curl'
import { buildFetch } from '../lib/build-fetch'
import { useAppearanceSearch } from '@/web/search'
import { abbreviateIdentifier, requestIdentityOf } from '../lib/request-identity'
import { requestBodyDownload, saveTextFile } from '../lib/request-body-download'
import {
  PROTOCOL_LABEL,
  distinctAttemptErrorCode,
  distinctAttemptErrorMessage,
  formatAttemptOutcome,
  formatStatus,
  formatTime,
  formatTransport,
} from '../lib/format'
import { RequestContentsSheet } from './request-contents-sheet'
import { DetailSection, MetricCard, MetaFact, CopyIconButton, METRIC_CARD_GRID_CLASS, type MetricCardProps } from './request-detail-primitives'

interface RequestLogDetailRowProps {
  /** 列表接口已经拿到的基础记录；详情接口还没回来时也能渲染头部与尝试列表。 */
  log: RequestLogEntry
  /** 展开后才按需取回的详情；正文摘要与改写规则名字都在这里。 */
  detail: RequestLogDetail | null
  modelName: string
  /** 记录里那个逻辑模型名此刻已不再对应一条活跃配置（被删了）。 */
  modelDeleted: boolean
  detailLoading: boolean
  detailError: string | null
}
interface StatusBadgeProps {
  status: string
}

interface RequestLogIdLinkProps {
  requestId: string
}

interface CopyRequestButtonProps {
  /** 客户端视角的报文身份（方法、路径、头）。正文不在这里，点按钮时现取。 */
  content: RequestContentSummary | null
  /** 代理监听的地址，用来把记录的路径拼成可直接执行的绝对 URL。 */
  origin: string | null
}

interface ProviderRouteProps {
  attempts: RequestLogEntryAttempt[]
  /** 客户端协议；用来判断某次尝试是否发生了协议转换。 */
  clientProtocol: string | null
  /** 客户端跳声明的传输形态。**预期**：用来点出「要了增量却拿到整包」这种上游违约。 */
  transport: TransportKind
  onSelect: (attemptId: string) => void
}

const RUNTIME_LOG_RETENTION_DAYS = 3
const RUNTIME_LOG_RETENTION_MS = RUNTIME_LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000

const STATUS_BADGE: Record<string, string> = {
  pending: 'bg-info/10 text-info',
  success: 'bg-success/10 text-text-success',
  failed: 'bg-destructive/10 text-text-destructive',
  cancelled: 'bg-inset text-text-tertiary',
}

export function RequestStatusBadge(props: StatusBadgeProps) {
  const t = useTranslation()
  return (
    <Badge variant="outline" className={cn('font-normal', STATUS_BADGE[props.status] ?? '')}>
      {formatStatus(t, props.status)}
    </Badge>
  )
}

/** 路由整体结论。只提炼「整条路由都失败且原因一致」的事实，避免每一行重复同一句话。 */
interface RouteSummary {
  count: number
  /** 成功尝试的下标（0 起）；全部失败时为 `null`。 */
  successIndex: number | null
  /** 全部失败且错误信息一致时归纳出的那一条；其余情况为 `null`。 */
  commonErrorMessage: string | null
}

function summarizeRoute(attempts: RequestLogEntryAttempt[]): RouteSummary {
  const successIndex = attempts.findIndex(attempt => attempt.status === 'success')
  // 重试后成功时，前面的失败只是过程而不是结论：把它的错误信息留在行内，
  // 不要提升成路由结论，否则会让人误判这次请求整体是失败的。
  const failures = successIndex >= 0 ? [] : attempts.filter(attempt => attempt.status !== 'success')
  const messages = new Set(failures.map(attempt => attempt.errorMessage ?? '').filter(Boolean))

  return {
    count: attempts.length,
    successIndex: successIndex >= 0 ? successIndex : null,
    commonErrorMessage: messages.size === 1 ? [...messages][0] : null,
  }
}

/**
 * 路由结论的口径说明（悬停展开，不占正文）。
 *
 * 这条结论是**从下面的尝试行归纳出来的**，而不是新数据：把「首次即成功 / 第几次成功 /
 * 全部失败」固定写在标题下面，等于把下面那列已经逐行报过的结果再说一遍，而真正要看的
 * 尝试列表被推下去一行。失败原因也一并归到这里——它本来就是「为什么这三行都红了」的答案，
 * 行内的错误码与错误文本一格都没少。
 *
 * 没尝试记录时不写："0 次尝试全部失败" 不是信息，是噪声。
 */
function routeSummaryHint(t: AppTranslator, summary: RouteSummary): string | undefined {
  if (summary.count === 0) return undefined
  const parts = [
    summary.successIndex === null
      ? t('requestLogs.route.allFailed', { count: summary.count })
      : summary.successIndex === 0
        ? t('requestLogs.route.firstSucceeded')
        : t('requestLogs.route.succeededAt', { index: summary.successIndex + 1 }),
  ]
  // 只有一次尝试时不补次数：结论本身已经把"第一次就成功"说完了。
  if (summary.count > 1 && summary.successIndex !== null) {
    parts.push(t('requestLogs.route.totalAttempts', { count: summary.count }))
  }
  if (summary.commonErrorMessage !== null) parts.push(summary.commonErrorMessage)
  return parts.join(' · ')
}

/**
 * 「查看日志」是与标题同一行的 outline 按钮，文案沿用侧边栏对 `/logs` 的称呼。
 * 用 `Link` 而不是 `navigate()`：深链本身可被中键/右键新开，跳转语义正确。
 */
function RequestLogIdLink(props: RequestLogIdLinkProps) {
  const t = useTranslation()
  const appearance = useAppearanceSearch()
  return (
    <Button asChild variant="outline" size="sm" className="shrink-0">
      <Link
        to={routePaths.logs}
        search={{ q: props.requestId, ...appearance }}
        title={t('requestLogs.detail.viewRuntimeLogsTitle')}
        // 点击链接不应该顺带选中/展开这一行。
        onClick={event => event.stopPropagation()}
      >
        <ScrollText size={13} aria-hidden />
        {t('requestLogs.detail.viewRuntimeLogs')}
      </Link>
    </Button>
  )
}

/**
 * 「复制请求」：把客户端那次请求还原成可直接粘贴执行的代码。
 *
 * 主按钮仍然是「复制为 cURL」——这是最常用的一档，保持一键可用；
 * 右侧的小三角把另外两种形态（fetch、下载完整请求体）收进菜单，
 * 免得为了一个偶发需求把按钮本身拆成三颗。
 *
 * 正文可能有几百 KB 且包含任意字符，所以转义全部交给 `buildCurl` / `buildFetch`；
 * 这里只负责把记录的路径接上代理地址、现取正文，以及与「查看日志」保持同一行、同一尺寸。
 * 没有报文记录时按钮照常占位（禁用 + 说明原因），避免详情卡头部随数据有无而跳动。
 */
function CopyRequestButton(props: CopyRequestButtonProps) {
  const t = useTranslation()
  const toast = useToast()
  const queryClient = useQueryClient()
  const [copied, setCopied] = React.useState(false)
  const [pending, setPending] = React.useState<'curl' | 'fetch' | 'download' | null>(null)
  const timerRef = React.useRef<number | null>(null)

  React.useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current)
  }, [])

  const content = props.content
  // 两种复制都要把记录的路径拼成绝对 URL，因此地址缺失时整组都不成立；
  // 下载只要正文，与地址无关，由它自己判可用性。
  const available = content !== null && props.origin !== null
  const busy = !available || pending !== null
  const label = copied ? t('common.action.copied') : t('requestLogs.detail.copyRequest')
  const title = available ? t('requestLogs.detail.copyRequestTitle') : t('requestLogs.detail.copyRequestUnavailable')

  // 请求体不在详情里（正文按需取）。三种动作都要它，因此统一在这里取一次，
  // 取回来的那份同时进缓存，正文面板直接命中。
  const loadRequestBody = async (target: RequestContentSummary): Promise<string | null> => {
    const bodies = await fetchRequestLogBodies(target.requestId, queryClient)
    return bodies.contents.find(item => item.id === target.id)?.requestBody ?? null
  }

  const fail = (error: unknown) => {
    toast.error(error instanceof Error ? error.message : t('common.action.copyFailed'))
  }

  const copyAs = async (mode: 'curl' | 'fetch') => {
    if (content === null || props.origin === null) return
    setPending(mode)
    try {
      const input = {
        url: `${props.origin}${content.requestPath}`,
        method: content.requestMethod,
        headers: content.requestHeaders,
        body: await loadRequestBody(content),
      }
      await navigator.clipboard.writeText(mode === 'curl' ? buildCurl(input) : buildFetch(input))
      setCopied(true)
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
      timerRef.current = window.setTimeout(() => setCopied(false), 1500)
    } catch (error) {
      fail(error)
    } finally {
      setPending(null)
    }
  }

  const download = async () => {
    if (content === null) return
    setPending('download')
    try {
      const file = requestBodyDownload({
        requestId: content.requestId,
        method: content.requestMethod,
        body: await loadRequestBody(content),
      })
      // 「没采到正文」不是操作失败，而是这次请求本来就没有可下载的东西：
      // 说清事实即可，不冒充成错误。
      if (file === null) {
        toast.error(t('requestLogs.detail.downloadBodyEmpty'))
        return
      }
      saveTextFile(file)
    } catch (error) {
      fail(error)
    } finally {
      setPending(null)
    }
  }

  return (
    <div className="flex shrink-0 items-stretch">
      <Button
        variant="outline"
        size="sm"
        className={cn('rounded-r-none', copied && 'text-text-success')}
        disabled={busy}
        title={title}
        aria-label={title}
        onClick={event => {
          event.stopPropagation()
          void copyAs('curl')
        }}
      >
        {pending === 'curl' ? <LoaderCircle size={13} className="animate-spin" aria-hidden /> : copied ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}
        {label}
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            className="rounded-l-none px-1.5"
            disabled={busy}
            title={t('requestLogs.detail.copyRequestMenuTitle')}
            aria-label={t('requestLogs.detail.copyRequestMenuTitle')}
            onClick={event => event.stopPropagation()}
          >
            {pending === null ? <ChevronDown size={13} aria-hidden /> : <LoaderCircle size={13} className="animate-spin" aria-hidden />}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" sideOffset={6} className="w-56">
          <DropdownMenuItem onSelect={() => void copyAs('curl')} className="gap-2">
            <Terminal size={14} aria-hidden />
            <span className="min-w-0 flex-1 truncate">{t('requestLogs.detail.copyAsCurl')}</span>
            {/* cURL 是主按钮那一档，菜单里要写明，否则会让人以为两个入口做的事不一样。 */}
            <span className="shrink-0 font-mono system-2xs-regular text-text-quaternary">
              {t('requestLogs.detail.copyAsDefault')}
            </span>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void copyAs('fetch')} className="gap-2">
            <Code size={14} aria-hidden />
            <span className="min-w-0 flex-1 truncate">{t('requestLogs.detail.copyAsFetch')}</span>
          </DropdownMenuItem>
          <DropdownMenuSeparator className="bg-components-panel-border" />
          <DropdownMenuItem onSelect={() => void download()} disabled={content === null} className="gap-2">
            <Download size={14} aria-hidden />
            <span className="min-w-0 flex-1 truncate">{t('requestLogs.detail.downloadBody')}</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

interface AttemptRowProps {
  attempt: RequestLogEntryAttempt
  index: number
  clientProtocol: string | null
  transport: TransportKind
  summary: RouteSummary
  onSelect: (attemptId: string) => void
}

/**
 * 单次尝试一行。
 *
 * 一个结果事实只有一处落点：HTTP 状态 → 结果徽标；是否继续切换 → 「可重试」；
 * 错误码若是状态码的副本则不再出现；共同错误信息由路由顶部统一说明。
 */
function AttemptRow(props: AttemptRowProps) {
  const t = useTranslation()
  const { attempt, summary } = props
  const ok = attempt.status === 'success'
  const upstreamLabel = attempt.upstreamProtocol === null
    ? null
    : PROTOCOL_LABEL[attempt.upstreamProtocol] ?? attempt.upstreamProtocol
  // 上游协议与客户端协议一致时不必逐行重复——那是绝大多数情况，只有转换才值得标出来。
  const converted = props.clientProtocol !== null
    && attempt.upstreamProtocol !== null
    && attempt.upstreamProtocol !== props.clientProtocol
  // 完全相同的错误信息已经在路由顶部说过一次，行内只补充「与共同结论不同」的部分；
  // 与 HTTP 状态同义的「上游返回 401」也不再重复一遍。
  const message = distinctAttemptErrorMessage(attempt)
  const errorMessage = message && message !== summary.commonErrorMessage ? message : null
  const errorCode = distinctAttemptErrorCode(attempt)
  // 客户端跳与上游跳对「这份响应是不是增量」的说法不一致，是上游没兑现预期；一致时不再占用版面。
  const transportMismatch = !ok
    && attempt.upstreamTransport !== null
    && (props.transport === 'http-stream') !== (attempt.upstreamTransport === 'http-stream')

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={t('requestLogs.attempt.viewDetail', { index: props.index + 1 })}
      className="group grid w-full cursor-pointer grid-cols-[18px_minmax(0,1fr)_auto_auto_12px] items-center gap-3 px-3 py-2 text-left transition-colors hover:bg-state-base-hover focus-visible:bg-state-base-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-state-accent-solid"
      title={attempt.url}
      onClick={() => props.onSelect(attempt.id)}
      onKeyDown={event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          props.onSelect(attempt.id)
        }
      }}
    >
      <span className={cn(
        'flex size-4.5 items-center justify-center rounded font-mono system-2xs-medium',
        ok ? 'bg-success/10 text-text-success' : 'bg-destructive/10 text-text-destructive',
      )}>
        {props.index + 1}
      </span>

      <div className="min-w-0">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="shrink-0 system-xs-medium text-text-primary">{attempt.providerName}</span>
          <span aria-hidden className="shrink-0 text-text-quaternary">/</span>
          <span className="min-w-0 truncate font-mono system-xs-regular text-text-tertiary">{attempt.providerModelName}</span>
          {converted && upstreamLabel && (
            <Badge variant="warning" className="shrink-0 font-normal">
              {t('requestLogs.attempt.converted', { protocol: upstreamLabel })}
            </Badge>
          )}
        </div>
        {(errorMessage || errorCode) && (
          <div className="mt-0.5 flex min-w-0 items-center gap-1.5 system-2xs-regular text-text-destructive">
            {errorCode && <span className="shrink-0 font-mono">{errorCode}</span>}
            {errorMessage && <span className="min-w-0 truncate">{errorMessage}</span>}
          </div>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <Badge variant={ok ? 'success' : 'destructive'} className="font-normal">
          {formatAttemptOutcome(t, attempt)}
        </Badge>
        {attempt.retryable && !ok && <Badge variant="warning" className="font-normal">{t('requestLogs.attempt.retryable')}</Badge>}
        {transportMismatch && <Badge variant="warning" className="font-normal">{t('requestLogs.attempt.transportMismatch')}</Badge>}
      </div>

      <div className="shrink-0 text-right font-mono system-2xs-regular tabular-nums">
        <div className="text-text-secondary">{formatMilliseconds(attempt.durationMilliseconds)}</div>
        {attempt.ttftMilliseconds !== null && (
          <div className="text-text-quaternary">{t('requestLogs.attempt.firstToken', { value: formatMilliseconds(attempt.ttftMilliseconds) })}</div>
        )}
      </div>

      <ChevronRight
        size={12}
        aria-hidden
        className="text-text-quaternary transition-transform group-hover:translate-x-0.5 group-hover:text-text-primary group-focus-visible:text-text-primary"
      />
    </div>
  )
}

function ProviderRoute(props: ProviderRouteProps) {
  const t = useTranslation()
  const summary = React.useMemo(() => summarizeRoute(props.attempts), [props.attempts])

  return (
    <DetailSection
      icon={Route}
      title={t('requestLogs.route.title')}
      info={routeSummaryHint(t, summary)}
    >
      <div className="divide-y divide-border/50">
        {props.attempts.map((attempt, index) => (
          <AttemptRow
            key={attempt.attemptIndex}
            attempt={attempt}
            index={index}
            clientProtocol={props.clientProtocol}
            transport={props.transport}
            summary={summary}
            onSelect={props.onSelect}
          />
        ))}
        {props.attempts.length === 0 && (
          <div className="px-3 py-6 text-center system-xs-regular text-text-tertiary">{t('requestLogs.route.noAttempts')}</div>
        )}
      </div>
    </DetailSection>
  )
}

interface RawUsageProps {
  usage: RequestLogEntry['rawUsage']
}

/**
 * 原始 Usage 原样展示。
 *
 * 没有 usage 时不给整块换一套写法：卡片、标题、在栅格里的位置全都不变，
 * 只是正文换成一句说明。否则同一张请求列表里「有用量」和「没用量」两种行长得完全不一样，
 * 上下滚动时整页都在跳。
 *
 * 口径写在标题旁的 info 里而不是正文第一行：这块展示的是**服务该请求的那次尝试**报回的
 * 用量，不是这个请求历次尝试用量的合并（详见 `recordAttemptUsage`）。
 */
function RawUsage(props: RawUsageProps) {
  const t = useTranslation()
  const rawUsage = props.usage ? JSON.stringify(props.usage, null, 2) : null

  return (
    <DetailSection
      icon={Braces}
      title={t('requestLogs.usage.title')}
      info={t('requestLogs.usage.provenance')}
      action={rawUsage ? <CopyIconButton label={t('requestLogs.usage.copy')} value={rawUsage} /> : undefined}
    >
      {rawUsage
        ? <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-all bg-inset p-3 font-mono system-2xs-regular text-text-secondary">{rawUsage}</pre>
        : <p className="px-3 py-3 system-xs-regular text-text-quaternary">{t('requestLogs.usage.empty')}</p>}
    </DetailSection>
  )
}

/**
 * 指标集合是固定的六枚：耗时、重试耗时、首字延迟、首字占比、速度、缓存命中率。
 * 没有值的照样占格，值显示「—」。
 *
 * 不用「有值才出现」的写法，是因为那样每次请求的格子数量和顺序都不一样，
 * 上下扫的时候数字会跑到别的列上，也没法一眼看出「哪一格是空的」——
 * 而「这里没有数」本身就是排障要知道的事。
 *
 * 这六格分两类：**四枚是读出来的数**（总耗时、首字延迟、速度、缓存命中率），
 * **两枚是算出来的数**（重试耗时、首字占比）。后者在用量报文里没有对应字段，
 * 只能把已经落库的事实相减、相除得到——它们回答的也正是单看任何一个原始数都答不了的问题：
 * 这段时间是花在「等第一个字」上还是花在「传完」上，总耗时里有多少是被放弃的尝试吃掉的。
 *
 * Token 的各路明细（总量、输入、输出、思考、缓存读取、缓存写入）不在这排格子里重复一遍：
 * 它们本来就在右边的「原始 Usage」里逐项列出，而且是上游原样报回来的数字。
 * 同一批数字抄两份，改口径时只会让两份各自漂移。
 *
 * 口径统一到「服务该请求的那次尝试」：首字延迟、速度与缓存命中率读的都是那次尝试的值
 * （请求级用量本来就是它镜像过来的一份，`ttftMilliseconds` 也是按它现算的），
 * 所以多次重试的请求不会把历次尝试的数字加在一起。
 * 「总耗时」与「首字占比」是请求级事实——客户端等的是整条链路，不是某一个候选；
 * 「重试耗时」刻意只数被放弃的尝试，网关自身的开销不混进去。
 */
function buildMetrics(t: AppTranslator, log: RequestLogEntry | RequestLogDetail, tps: string): MetricCardProps[] {
  // 任一侧没记到用量就写「—」：上游压根没报缓存字段时，算出来的是「命中率 0%」，
  // 而那会被读成「这次一次都没命中」——两件事必须分得开。
  const hitRate = log.cachedInputTokens == null || log.inputTokens == null
    ? null
    : cacheHitRate(log.cachedInputTokens, log.inputTokens)
  const failoverDuration = failoverDurationOf(log)
  const ttftShare = firstTokenShareOf(log)

  return [
    // 没有终态就没有可信的总耗时：`pending` 行显示「—」，不把占位值当测量结果。
    { label: t('requestLogs.metric.totalDuration'), value: formatMilliseconds(requestTotalDurationMilliseconds(log)) },
    {
      // 重试过才给色调：它不为零就是「这次多花了几秒在没有交付的尝试上」，值得一眼看见。
      label: t('requestLogs.metric.failoverDuration'),
      value: formatMilliseconds(failoverDuration),
      tone: failoverDuration !== null && failoverDuration > 0 ? 'destructive' : 'default',
    },
    { label: t('requestLogs.metric.ttft'), value: formatMilliseconds(log.ttftMilliseconds) },
    { label: t('requestLogs.metric.ttftShare'), value: ttftShare == null ? '—' : formatPercent(ttftShare) },
    { label: t('requestLogs.metric.outputSpeed'), value: tps === '—' ? '—' : `${tps} t/s` },
    { label: t('requestLogs.metric.cacheHitRate'), value: hitRate == null ? '—' : formatPercent(hitRate) },
  ]
}

export function RequestLogDetailRow(props: RequestLogDetailRowProps) {
  const t = useTranslation()
  const locale = useLocale()
  const proxyStatus = useProxyStatus()
  const log = props.detail ?? props.log
  const { modelName } = props
  // 服务该请求的那次尝试恒为最后一次：故障转移一旦交付就停止，被放弃的尝试不会排在它后面。
  // 它是这张详情卡片全部尝试级口径的来源，也是「有成功记录时必然是那一条」的原因。
  const servingAttempt = servingAttemptOf(log)
  // 头部那串编号优先用上游发的那个：本地 `req_` 只在本进程有意义，用户拿它去问上游没人认。
  // 拿不到（上游没回这个头、或只把它写在响应体里而这次尝试没到收尾）才回退本地 id。
  const identity = requestIdentityOf(servingAttempt ?? null, log.id)
  // 上游协议是尝试级事实：故障转移的请求可能先后朝不同协议发出过请求，
  // 头部只标出真正交付那次尝试用的是哪个上游协议，与客户端拿到什么形态的响应无关
  // （那是请求级 `transport` 与尝试级 `upstreamTransport` 说的事）。
  const upstreamProtocol = servingAttempt?.upstreamProtocol ?? null
  // 速度按 `@common/metrics` 的唯一定义现算，与列表行、统计分析三处一致。
  const tps = formatOutputSpeed(requestOutputTokensPerSecond(log))
  const contents = props.detail?.contents ?? null
  const requestRewriteRules = props.detail?.requestRewriteRules ?? null
  const [selectedAttemptId, setSelectedAttemptId] = React.useState<string | null>(null)
  // 正文不在这一层取，交给侧滑面板自己按需拉（库里最大的列，见 issue #23）：
  // 面板只在用户点开某个尝试的正文时才挂载，请求还挂着时也由面板自己轮询。
  const canOpenRuntimeLogs = Date.now() - log.createdTime <= RUNTIME_LOG_RETENTION_MS
  // 客户端请求的绝对地址：代理监听地址 + 记录下来的路径。拿不到监听地址就不拼，宁可禁用。
  const origin = resolveProxyOrigin(proxyStatus?.host ?? null, proxyStatus?.port ?? null)

  const clientLabel = log.clientProtocol === null
    ? t('requestLogs.detail.unrecognizedProtocol')
    : PROTOCOL_LABEL[log.clientProtocol] ?? log.clientProtocol
  // 没发生转换就不提「原生协议」——那是一句只说明「没别的事」的负向噪音。
  const converted = log.clientProtocol !== null && upstreamProtocol !== null && upstreamProtocol !== log.clientProtocol
  const protocolText = converted
    ? `${clientLabel} → ${PROTOCOL_LABEL[upstreamProtocol!] ?? upstreamProtocol}`
    : clientLabel
  const metrics = buildMetrics(t, log, tps)

  return (
    <tr className="bg-inset">
      <td colSpan={11} className="border-b border-border/40 p-0">
        {/*
         * `contain: inline-size` 同实时详情那一行：展开区里有错误信息、模型名这类长串，
         * 而这张表是自动布局——跨列单元格里最长的那串会被算进列宽，把整张表掉宽、
         * 掉到容器装不下时再冒出一条横向滚动条。加上它之后，这块的固有宽度不再参与列宽计算。
         */}
        <div className="bg-card px-5 py-4 contain-[inline-size]">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3 border-b border-border/50 pb-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="system-sm-medium text-text-primary">{t('requestLogs.detail.title')}</span>
                <RequestStatusBadge status={log.status} />
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 system-2xs-regular">
                {log.logicalModelId === null
                  ? <MetaFact label={t('requestLogs.detail.logicalModel')} value={t('requestLogs.detail.unresolved')} />
                  : (
                    <MetaFact
                      label={t('requestLogs.detail.logicalModel')}
                      value={modelName}
                      tag={props.modelDeleted ? <DeletedTag /> : null}
                    />
                  )}
                <MetaFact
                  label={t(converted ? 'requestLogs.detail.convertedProtocol' : 'requestLogs.detail.protocol')}
                  value={protocolText}
                  tone={converted ? 'warning' : 'default'}
                />
                {/* 传输形态是客户端跳声明的预期，与上游跳实际怎么回无关。 */}
                <MetaFact label={t('requestLogs.detail.transport')} value={formatTransport(t, log.transport)} />
                <MetaFact label={t('common.label.time')} value={formatTime(locale, log.createdTime)} />
                {/* 标签跟着来源走：展示的是上游那串时就说清楚，免得读者把它当成我方流水号去查。 */}
                <MetaFact
                  label={t(identity.fromUpstream ? 'requestLogs.contents.fact.upstreamRequestId' : 'requestLogs.detail.requestId')}
                  value={abbreviateIdentifier(identity.value)}
                  title={identity.value}
                  mono
                  copyValue={identity.value}
                />
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {canOpenRuntimeLogs && <RequestLogIdLink requestId={log.id} />}
              <CopyRequestButton content={contents?.[0] ?? null} origin={origin} />
            </div>
          </div>

          {/* auto-fill（而非 auto-fit）：只有一两个指标有值时也让格子保持统一宽度，不被拉满整行。 */}
          <div className={METRIC_CARD_GRID_CLASS}>
            {metrics.map(metric => <MetricCard key={metric.label} {...metric} />)}
          </div>

          {/* 两栏是固定的：没有原始 Usage 时右栏也留住，只把正文换成一句说明，
              免得同一张表里两种行的版式来回跳。 */}
          <div className="mt-4 grid gap-3 lg:grid-cols-[minmax(0,1.35fr)_minmax(280px,.65fr)]">
            <ProviderRoute
              attempts={log.attempts}
              clientProtocol={log.clientProtocol}
              transport={log.transport}
              onSelect={setSelectedAttemptId}
            />
            <RawUsage usage={log.rawUsage} />
          </div>
          <RequestContentsSheet
            contents={contents}
            attemptContents={props.detail?.attemptContents ?? null}
            requestId={log.id}
            pollBodies={log.status === 'pending'}
            attempts={log.attempts}
            requestRewriteRules={requestRewriteRules}
            clientProtocol={log.clientProtocol}
            loading={props.detailLoading}
            error={props.detailError}
            selectedAttemptId={selectedAttemptId}
            servingAttemptId={servingAttempt?.id ?? null}
            onClose={() => setSelectedAttemptId(null)}
          />
        </div>
      </td>
    </tr>
  )
}
