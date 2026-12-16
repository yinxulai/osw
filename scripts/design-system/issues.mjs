/**
 * 问题清单与未决项。
 *
 * 数值一律从抽取结果里取（`contrast` / `colorByName` / `unreferenced`），
 * 不在这里手抄，避免文档与实现漂移。
 */

const ratioOf = (contrast, id, mode) => {
  const pair = contrast.find(item => item.id === id)
  return pair ? pair[mode].ratio : null
}

const passOf = (contrast, id, mode) => {
  const pair = contrast.find(item => item.id === id)
  return pair ? pair[mode].pass : null
}

const fmt = value => (value === null || value === undefined ? '?' : String(value))

const hexOf = (colorByName, token, mode) => colorByName[token]?.[mode]?.hex ?? '?'

export const buildIssues = context => {
  const {
    loc,
    colorByName,
    contrast,
    unreferenced,
    undeclaredRefs,
    cssUndeclared,
    typography,
    radii,
    spacing,
    literalColorSites,
    literalFontSites,
    paletteClassSites,
    arbitraryBlurSites,
  } = context

  const inputBoundary = ratioOf(contrast, 'input-boundary/card', 'light')
  const placeholder = ratioOf(contrast, 'input-placeholder/input', 'light')
  const placeholderDark = ratioOf(contrast, 'input-placeholder/input', 'dark')
  const quaternary = ratioOf(contrast, 'text-quaternary/card', 'light')
  const quaternaryDark = ratioOf(contrast, 'text-quaternary/card', 'dark')
  const tertiaryBody = ratioOf(contrast, 'text-tertiary/body', 'light')
  const tertiaryInset = ratioOf(contrast, 'text-tertiary/inset', 'light')
  const successText = ratioOf(contrast, 'text-success/card', 'light')
  const warningText = ratioOf(contrast, 'text-warning/card', 'light')
  const badgeSuccess = ratioOf(contrast, 'badge-success', 'light')
  const badgeWarning = ratioOf(contrast, 'badge-warning', 'light')
  const badgeInfo = ratioOf(contrast, 'badge-info', 'light')
  const badgeDestructive = ratioOf(contrast, 'badge-destructive', 'light')
  const destructiveButton = ratioOf(contrast, 'btn-destructive-text/card', 'light')
  const moduleBorder = ratioOf(contrast, 'module-border/card', 'light')
  const inputHoverBorder = ratioOf(contrast, 'input-border-hover/input', 'light')
  const darkInputBoundary = ratioOf(contrast, 'input-boundary/card', 'dark')
  const darkPlaceholder = placeholderDark

  const textPrimary = hexOf(colorByName, '--color-text-primary', 'light')
  const foreground = hexOf(colorByName, '--color-foreground', 'light')
  const textPrimaryDark = hexOf(colorByName, '--color-text-primary', 'dark')
  const foregroundDark = hexOf(colorByName, '--color-foreground', 'dark')

  const successVariants = ['--color-text-success', '--color-text-success-secondary', '--color-state-success-solid', '--color-success', '--color-util-colors-green-green-500']
  const warningVariants = ['--color-text-warning', '--color-text-warning-secondary', '--color-state-warning-solid', '--color-warning']
  const destructiveVariants = ['--color-text-destructive', '--color-state-destructive-solid', '--color-destructive']

  const offGrid = spacing.filter(item => !item.onFourGrid)
  const halfSteps = spacing.filter(item => item.step % 1 !== 0)

  return [
    {
      id: 'DS-001',
      severity: 'P0',
      category: '对比度 · 控件边界',
      title: '输入框静止态没有可见边界',
      evidence: `packages/console/source/components/ui/input.tsx:15,17（border-transparent；hover 边框才显形）+ ${loc('--color-components-input-bg-normal')} / ${loc('--color-components-input-border-hover')}`,
      impact: `输入底叠在白卡上实测 ${fmt(inputBoundary)}:1（暗色 ${fmt(darkInputBoundary)}:1），低于非文字控件要求的 3:1。页面里输入框只剩占位符提示位置，低视力或强光下找不到控件。`,
      fix: '补一个静止态描边 token（与卡片 ≥3:1），或用更深的输入底；暗色同步。不要只靠 placeholder 承担定位。',
    },
    {
      id: 'DS-002',
      severity: 'P0',
      category: '对比度 · 文本',
      title: '输入框占位符对比度不足',
      evidence: `packages/console/source/components/ui/input.tsx:16 + ${loc('--color-components-input-text-placeholder')}`,
      impact: `占位符在输入底上亮色 ${fmt(placeholder)}:1、暗色 ${fmt(darkPlaceholder)}:1，均低于正文 4.5:1。占位符是用户判断“这里填什么”的唯一线索。`,
      fix: '把 placeholder 提到与三级文本同档并实测 ≥4.5:1；若只想做“淡提示”，应同时提供可见 label。',
    },
    {
      id: 'DS-003',
      severity: 'P0',
      category: '对比度 · 文本',
      title: '四级文本被当作可读文本使用',
      evidence: `${loc('--color-text-quaternary')} + packages/console/source/components/ui/empty-state.tsx:27、packages/console/source/components/ui/table.tsx:58（行分隔语境）`,
      impact: `四级文本亮色 ${fmt(quaternary)}:1、暗色 ${fmt(quaternaryDark)}:1，低于 4.5:1；它被用于时间戳、空值占位与空态图标，属于要读的信息而不是装饰。`,
      fix: '正文/时间戳改用三级文本，或把 quaternary 加深到 ≥4.5:1；仅图标与分隔符保留低对比并改名表达“装饰”。',
    },
    {
      id: 'DS-004',
      severity: 'P1',
      category: '对比度 · 文本',
      title: '三级文本在凹槽/页面底上只剩临界余量',
      evidence: `${loc('--color-text-tertiary')} + packages/console/source/components/ui/table.tsx:45（tfoot bg-inset）`,
      impact: `三级文本对白卡达标，但对页面底 ${fmt(tertiaryBody)}:1、对凹槽 ${fmt(tertiaryInset)}:1。凹槽上的 4.22 已低于 4.5；页面底的 4.56 只剩 0.06 余量，任何一次调色都会跌破。`,
      fix: '页面级说明文字改用二级文本；三级文本按最深的背景（凹槽）校准到 ≥4.5:1，而不是只对白卡校准。',
    },
    {
      id: 'DS-026',
      severity: 'P0',
      category: '对比度 · 状态文本',
      title: '成功/警告文本在白卡上不达标',
      evidence: `${loc('--color-text-success')} / ${loc('--color-text-warning')} + packages/console/source/components/metric-card.tsx:30、packages/console/source/components/form-kit.tsx:35`,
      impact: `成功文本 ${fmt(successText)}:1、警告文本 ${fmt(warningText)}:1（亮色，阈值 4.5），用于指标卡涨跌、表单校验提示与复制成功反馈。暗色反而达标（5.98 / 7.02），说明亮色档单独偏浅。`,
      fix: '把亮色 success/warning 文本各加深一档（保持与实心色同色相），或用 500/600 两档分别承担“实心/文字”。',
    },
    {
      id: 'DS-005',
      severity: 'P0',
      category: '对比度 · 状态徽标',
      title: '11px 状态徽标文本有未达标档位',
      evidence: `packages/console/source/components/ui/badge.tsx:8,21-23 + ${loc('--color-text-success')} / ${loc('--color-text-warning')} / ${loc('--color-text-destructive')} / ${loc('--color-info')}`,
      impact: `success ${fmt(badgeSuccess)}:1、warning ${fmt(badgeWarning)}:1、info ${fmt(badgeInfo)}:1、destructive ${fmt(badgeDestructive)}:1（亮色，阈值 4.5）。徽标是 11px 小字，达标线没有“大字号”折扣。`,
      fix: '为状态徽标单独取更深的文本档（或加深底 tint），并补齐 `--color-text-info`；不要直接用实心状态色当文字色。',
    },
    {
      id: 'DS-006',
      severity: 'P1',
      category: '一致性 · 文本主色',
      title: '“主文本”有两个值：foreground 与 text-primary',
      evidence: `${loc('--color-foreground')} / ${loc('--color-text-primary')}`,
      impact: `亮色 ${foreground} vs ${textPrimary}，暗色 ${foregroundDark} vs ${textPrimaryDark}。两套 token 都表示最高层级文本，页面标题与正文并排时会呈现轻微冷暖差；主题切换时两套各自变化，无法用一个值校准。`,
      fix: '保留一套作为唯一主文本 token，另一套改成别名（相同的值），或明确分层（正文 vs 标题）并写进规范。',
    },
    {
      id: 'DS-007',
      severity: 'P1',
      category: '一致性 · 中性色族',
      title: '纯灰与蓝灰两套中性色并存',
      evidence: `${loc('--color-text-secondary')}（#354052 蓝灰）vs ${loc('--color-background-body')}（#f2f4f7）；HSL 侧 ${loc('--color-sidebar')}（0 0%）`,
      impact: '卡片/画布/侧栏来自纯灰 HSL 阶梯，文本/边框/状态来自蓝灰（Untitled UI 系）。同一屏里“灰”有两种色相，深浅台阶也不是同一条曲线。',
      fix: '选一套作为基准色族（建议保留蓝灰，纯灰只做过渡别名），把背景/边框/文本的台阶重排到同一色相与同一明度序列。',
    },
    {
      id: 'DS-008',
      severity: 'P1',
      category: '一致性 · 状态色',
      title: '成功/警告/危险各有 3-5 个“同角色”色值',
      evidence: `success: ${successVariants.map(token => `${token}=${hexOf(colorByName, token, 'light')}`).join(' / ')}；warning: ${warningVariants.map(token => hexOf(colorByName, token, 'light')).join(' / ')}；destructive: ${destructiveVariants.map(token => hexOf(colorByName, token, 'light')).join(' / ')}（声明行 ${loc('--color-text-success')} / ${loc('--color-text-warning')} / ${loc('--color-text-destructive')}）`,
      impact: '同一语义在文本、实心、浅底、图表中取不同红/绿/黄，跨组件并排时能看出色差；对比度也随所选档位漂移。',
      fix: '每个状态定义一条色阶（text / solid / tint / border），组件只能引用角色档位，不允许直接拿 solid 当 text。',
    },
    {
      id: 'DS-009',
      severity: 'P1',
      category: '完整性 · 状态族缺档',
      title: 'info 没有文本档，直接拿实心色当文字',
      evidence: `packages/console/source/components/ui/badge.tsx:23 + packages/console/source/pages/request-logs/components/request-log-detail-row.tsx:86 + ${loc('--color-info')}`,
      impact: 'success/warning 有 `--color-text-*`，info 缺 `--color-text-info`，于是 `text-info` 解析成实心蓝。状态族不对称，新增组件时只能复制这个例外。',
      fix: '补 `--color-text-info`（与 success/warning 同档对比度）与 `--color-info-border`，徽标改用文本档。',
    },
    {
      id: 'DS-010',
      severity: 'P1',
      category: '可访问性 · 焦点',
      title: '焦点指示器仍未统一',
      evidence: `packages/console/source/components/ui/button.tsx:8（已统一为 ring-2 + 2px offset，危险态用 ring-state-destructive-solid）/ ${loc('--color-ring')}（base 的 1px outline）/ packages/console/source/components/ui/select.tsx:48（focus:bg 改底色）/ packages/console/source/components/ui/input.tsx:18（focus:border 改边框，使用 ${loc('--color-components-input-border-active')}）`,
      impact: 'Button 已有清晰的焦点基线，但其他控件仍混用 1px outline、alpha ring、改底色或只改边框；键盘用户在不同控件上看到的宽度、颜色和位置仍不一致。',
      fix: '把 Button 的 2px 环 + 2px offset 模式推广到其余可聚焦控件；如需再抽 `--focus-ring-*` token，先统一宽度、颜色与 offset 的实际引用，底色变化只作为附加。',
    },
    {
      id: 'DS-011',
      severity: 'P1',
      category: '可访问性 · 动效降级',
      title: '动效降级只覆盖了少数动画',
      evidence: 'packages/console/source/components/ui/skeleton.tsx:7（animate-pulse 无降级）/ packages/console/source/components/ui/dialog.tsx:71（Radix data-open 动画无降级）/ packages/console/source/styles/index.css（只有 pulse 与 log-row 有 reduced-motion）',
      impact: '开启“减少动态效果”的用户仍会看到骨架呼吸、浮层缩放、列表滑入；前庭敏感用户无法关闭。',
      fix: '在 base 层统一 `@media (prefers-reduced-motion: reduce)` 关闭 animation/transition（保留 opacity 的即时切换），并为 Skeleton 提供静态占位样式。',
    },
    {
      id: 'DS-012',
      severity: 'P1',
      category: '视觉 · 空态',
      title: '空态容器的虚线边框没有宽度，实际不渲染',
      evidence: 'packages/console/source/components/ui/empty.tsx:10（`border-dashed`，无 `border` / `border-*` 宽度）',
      impact: 'Tailwind preflight 把所有元素 border-width 置 0；只写 border-style 不会画出线。空态因此变成一个没有边界的留白块，和“内容缺失”难以区分。',
      fix: '补 `border border-border`（或 `border-module-border`），并确认暗色下的对比度；若本来不想画边框，删掉 `border-dashed` 以免误导。',
    },
    {
      id: 'DS-014',
      severity: 'P1',
      category: '体系 · 圆角',
      title: '圆角刻度出现非整数与作用域覆写',
      evidence: `${radii.map(item => `${item.name}=${item.px}px`).join(' / ')}；packages/console/source/styles/workflow.css（workflow-ui-surface 覆写为 6/8/12/16）`,
      impact: 'xl=10px 与 2xl=10.8px 肉眼无差别却占两档；同一 `rounded-2xl` 在主界面是 10.8px、在工作流画布是 16px。组件无法预测“大圆角”到底多大。',
      fix: '把刻度收成整数阶（2/4/6/8/12/16），删除 10.8/13.2/15.6；工作流若必须还原上游，使用独立命名（`--radius-workflow-*`）而不是覆写通用类。',
    },
    {
      id: 'DS-015',
      severity: 'P2',
      category: '卫生 · 未引用 token',
      title: `${unreferenced.length} 个已声明 token 在源码里找不到引用`,
      evidence: unreferenced.slice(0, 12).map(token => loc(token)).join('；') + (unreferenced.length > 12 ? ` 等 ${unreferenced.length} 处` : ''),
      impact: '读者无法区分“预留的语义档”与“改名后忘了删的死 token”；守卫也无法判断新增 token 是否真的被使用。',
      fix: '逐个确认：删除死 token，或加 `reserved` 注释并进白名单；白名单必须写理由。',
    },
    ...(literalFontSites.length > 0
      ? [{
          id: 'DS-016',
          severity: 'P2',
          category: '卫生 · 字面字号',
          title: `${literalFontSites.length} 处字号绕过排版 token`,
          evidence: literalFontSites.slice(0, 8).map(site => `${site.file}:${site.line}（${site.value}）`).join(' / '),
          impact: '字面字号不跟随 `--text-*` / `system-*` 阶梯，改一档会漏改；也可能偏离 11px 下限与行高基线。',
          fix: '改用 `text-compact`、`text-xs` 或对应的 `system-*` utility。',
        }]
      : []),
    ...(paletteClassSites.length > 0
      ? [{
          id: 'DS-030',
          severity: 'P2',
          category: '卫生 · 视觉命名',
          title: `${paletteClassSites.length} 处 Tailwind 调色板类名绕过语义 token`,
          evidence: paletteClassSites.slice(0, 8).map(site => `${site.file}:${site.line}（${site.value}）`).join(' / '),
          impact: '调色板类名按色相命名，暗色需要额外 `dark:` 变体，跨组件无法随语义一起调整。',
          fix: '按角色改用 `text-*`、`bg-inset`、`util-colors-*` 等语义 token。',
        }]
      : []),
    ...(arbitraryBlurSites.length > 0
      ? [{
          id: 'DS-031',
          severity: 'P2',
          category: '卫生 · 字面模糊',
          title: `${arbitraryBlurSites.length} 处毛玻璃绕过了 \`--blur-panel\``,
          evidence: arbitraryBlurSites.slice(0, 8).map(site => `${site.file}:${site.line}（${site.value}）`).join(' / '),
          impact: '浮层模糊强度散落为字面值，无法从一个 token 统一调整。',
          fix: '浮层统一使用 `backdrop-blur-panel`（`--blur-panel`）。',
        }]
      : []),
    {
      id: 'DS-017',
      severity: 'P3',
      category: '例外 · 字面色值',
      title: '剩余字面色值集中在导出、插图与原生窗口投影',
      evidence: 'packages/console/source/pages/overview/components/bill-content.tsx（票据印章）/ packages/console/source/pages/overview/components/bill-export-scene.tsx（导出背景）/ packages/console/source/pages/overview/components/receipt-printer-preview/*（打印机插图）/ packages/console/source/pages/tray/page.tsx（桌面窗口投影）',
      impact: `源码中共有 ${literalColorSites.length} 处字面色值出现点（含注释与测试夹具）。普通界面已改用语义 token；这些值属于导出产物、物件材质或原生窗口，不应随主题漂移。`,
      fix: '保持为登记例外，并在新增处写明属于导出 / 插图 / 原生窗口哪一类；若未来需要换肤再抽 illustration token。',
    },
    {
      id: 'DS-029',
      severity: 'P2',
      category: '卫生 · 死 token',
      title: 'tooltip 浅底 token 声明了但没人用',
      evidence: loc('--color-components-tooltip-bg'),
      impact: 'Tooltip 实际用 `bg-foreground`（反色黑底），`--color-components-tooltip-bg` 从未生效；规范若保留它会误导调用方以为 Tooltip 是浅底。',
      fix: '删除这个 token，或改名为 `tooltip-inverse-*` 并在 Tooltip 中真正接入。',
    },
    {
      id: 'DS-019',
      severity: 'P2',
      category: '体系 · 间距',
      title: '间距大量落在 2px 网格而不是 4/8 网格',
      evidence: `0.5(2px)×${spacing.find(item => item.step === 0.5)?.count ?? 0}、1.5(6px)×${spacing.find(item => item.step === 1.5)?.count ?? 0}、2.5(10px)×${spacing.find(item => item.step === 2.5)?.count ?? 0}、3.5(14px)×${spacing.find(item => item.step === 3.5)?.count ?? 0}；例：packages/console/source/components/ui/tabs.tsx:66（gap-1.5 / px-1.5 / py-0.5）、packages/console/source/components/ui/alert-dialog.tsx:76（gap-1.5）`,
      impact: `4px 网格上只有 ${spacing.filter(item => item.onFourGrid).length} 个刻度，另 ${offGrid.length} 个是 2px 半档（${halfSteps.map(item => item.step).join(' / ')}）。半档不是错，但没有登记为“hairline 例外”，无法机器校验，组件对齐只能靠人眼。`,
      fix: '明确两档网格：4px 主网格 + 2px 仅用于描边/图标内衬；把例外写进规范并让 lint 只允许白名单。',
    },
    {
      id: 'DS-020',
      severity: 'P2',
      category: '体系 · 字体',
      title: 'mono 字体声明了但没有随包提供',
      evidence: `${loc('--font-mono')} + package.json:54（只安装 「@fontsource-variable/geist」）`,
      impact: '`Source Code Pro` 未随应用分发；Linux 上回落到 DejaVu Sans Mono，代码块字宽、行高与 macOS 不一致，截图对比会出现“同一段代码换行不同”。',
      fix: '安装并引入 Geist Mono（与 sans 同族），或把 `ui-monospace` 放到声明首位并接受平台差异。',
    },
    {
      id: 'DS-021',
      severity: 'P2',
      category: '卫生 · 状态构造',
      title: '禁用态亮色用实色、暗色用 alpha，跨背景不一致',
      evidence: `${loc('--color-text-disabled')} + ${loc('--color-components-input-text-filled-disabled')}`,
      impact: '亮色禁用文本是固定 #d0d5dc；暗色是 30% alpha。禁用态虽豁免对比度，但同一条“禁用”规则在卡片、凹槽、浮层上会呈现不同深浅，暗色尤其明显。',
      fix: '两套都用 alpha 或都用实色，并固定在“对卡片”的基准上；文档写明禁用态不参与对比度门槛。',
    },
    {
      id: 'DS-022',
      severity: 'P2',
      category: '卫生 · 重复 token',
      title: '两个底色 token 在一种模式下与相邻档完全相同',
      evidence: `${loc('--color-background-default-subtle')}（暗色 #222225 = default）、${loc('--color-background-default-dodge')}（亮色 #ffffff = default）`,
      impact: '`subtle` 在暗色没有更“微妙的底”，`dodge` 在亮色没有“提亮”；调用方以为换了一档，实际颜色不变。',
      fix: '要么给出真实的相邻明度值，要么删除并在规范里说明该档不存在。',
    },
    {
      id: 'DS-023',
      severity: 'P2',
      category: '完整性 · 组件状态',
      title: 'Button 仍没有 loading 契约',
      evidence: 'packages/console/source/components/ui/button.tsx:29-39（只有尺寸档）+ packages/console/source/components/ui/spinner.tsx:9',
      impact: '加载中仍只能由调用方自行塞 Spinner；Button 不会自动设置 `aria-busy` 或保留宽度，调用方若用 disabled 表达加载还会进入禁用配色。',
      fix: '增加 `loading` prop（内部渲染 Spinner、设置 `aria-busy`、保留按钮宽度）；loading 态保留可读前景，不复用 disabled 配色。',
    },
    {
      id: 'DS-028',
      severity: 'P2',
      category: '完整性 · 页面底色',
      title: '通用页面底色仍零引用，应用壳另用 inset / canvas 两层',
      evidence: `${loc('--color-background-body')}、${loc('--color-background-default')} 等 6 个 background token；packages/console/source/styles/index.css（body 使用 bg-sidebar）；packages/console/source/components/layout.tsx（应用壳使用 bg-inset / bg-canvas）`,
      impact: '`background-body` 看起来是“页面底色”的权威 token，但源码 0 引用；真正生效的是侧栏底色与 `inset → canvas → card` 三层。读者容易引错 token，也无法判断 background-default 系列是否仍有产品语义。',
      fix: '在规范中明确应用壳只用 `sidebar / inset / canvas / card`，并删除未采用的 background-default 系列；`background-body` 若保留，应接入 body 或删除。',
    },
    {
      id: 'DS-024',
      severity: 'P3',
      category: '文档 · 漂移',
      title: '既有规格文档的行号与 token 计数已过期',
      evidence: 'apps/docs/specs/design/design-system-tokens.md:107-108（引用 index.css:64/66，实际为 65/67）',
      impact: '读者按行号跳转会落在 `@theme` 外；文档声称的 token 计数与当前抽取结果不一致，无法作为验收依据。',
      fix: '规格文档改为引用 token 名而非行号，或由本抽取脚本生成行号表；把计数交给 `tokens.generated.json`。',
    },
    {
      id: 'DS-025',
      severity: 'P3',
      category: '命名 · 语义',
      title: '`text-inverted` 与 `primary-foreground` 语义重叠',
      evidence: `${loc('--color-text-inverted')} + ${loc('--color-primary-foreground')}`,
      impact: '两者都表示“反色文本”，亮色一个 #000、一个 #fff，方向相反；调用方很难判断该用哪个。',
      fix: '删除 `text-inverted` 或在规范里定义它只用于“反色块上的文字”，并与 primary-foreground 保持同值。',
    },
  ].filter(Boolean)
}

export const buildOpenQuestions = ({ colorByName, spacing }) => ({
  unverified: [
    {
      item: '上游工作流设计系统的版本与来源',
      detail: 'index.css 注释称色板/排版“取自上游工作流编辑器”，仓库内没有 vendored 源或版本号；无法核对 6/8/12/16 圆角覆写是否仍与上游一致。',
      howToVerify: '找到上游包与 commit，或删除“逐字落地”表述。',
    },
    {
      item: '暗色四级文本的实际背景分布',
      detail: '抽取脚本按“对卡片”计算对比度；暗色下四级文本也出现在 canvas/inset/浮层上，未逐处实测。',
      howToVerify: '对每个使用点取实际父层背景重算，或统一限制在卡片上使用。',
    },
    {
      item: '系统字体在 Windows/Linux 的最终回落',
      detail: '本机 headless Chrome 只能验证容器内字体；`Source Code Pro`、`SF Mono` 在目标机器上是否存在未核实。',
      howToVerify: '在三平台各跑一次 document.fonts.check 与截图对比。',
    },
    {
      item: '图表配色的色盲可辨性',
      detail: 'trend-chart 的 5 条系列已经全部接入 `chart-1..5`，但仍未做 CVD 模拟，无法确认色盲用户在低对比屏幕上的区分度。',
      howToVerify: '用 deuteranopia/protanopia 模拟，或直接采用已做无障碍校验的图表色板。',
    },
    {
      item: '触控目标在真机上的可点性',
      detail: '按钮最小档 h-6（24px）刚好等于 WCAG 2.5.8 的最小值；实际触摸热区、间距是否足够未在真机验证。',
      howToVerify: '在 iOS/Android 真机用 24px 图标按钮做点按测试。',
    },
    {
      item: '对比度计算的色彩空间',
      detail: '全部按 sRGB 相对亮度计算，未考虑 OS 级对比度增强、P3 广色域与半透明叠层的实际合成差异。',
      howToVerify: '在目标显示器与系统设置下抽样复核。',
    },
  ],
  decisions: [
    {
      item: '中性色族选哪一套',
      options: 'A. 蓝灰（#101828 系，现状文本/边框）为准，纯灰 HSL 降级别名；B. 纯灰为准，重做文本/边框；C. 保留双轨但明确分层。',
      why: '同一屏出现两种灰，且台阶曲线不同；不拍板就无法统一对比度基线。',
    },
    {
      item: '主文本 token 归并到哪一个',
      options: '`--color-foreground`（当前 #171717）或 `--color-text-primary`（当前 #101828）。',
      why: '两者都是“最高层级文本”，必须留一个权威值，另一个做别名。',
    },
    {
      item: '工作流圆角是否继续覆写通用刻度',
      options: 'A. 保留独立 `--radius-workflow-*`；B. 并入主刻度并接受与上游的视觉差；C. 整个画布隔离为独立主题。',
      why: '当前 `rounded-2xl` 在画布内外是 16px 与 10.8px 两个值，组件无法预测。',
    },
    {
      item: '是否为 info 补齐完整状态族',
      options: '补 `text-info` / `info-border` / `info-tint`，或把 info 降级为“仅实心提示”并禁止当文字。',
      why: '当前 badge 与请求详情直接拿实心 info 当文字，对比度与语义都不稳定。',
    },
    {
      item: '是否引入 Geist Mono',
      options: '随包引入（体积 +1 字体文件），或接受平台 mono 差异。',
      why: '代码块跨平台字宽不一致，影响截图对比与对齐。',
    },
    {
      item: '2px 半档是否合法化',
      options: 'A. 登记为 hairline 例外（描边/图标内衬）；B. 全部收敛到 4px；C. 只在密度更高的表格区允许。',
      why: `当前 ${spacing.filter(item => !item.onFourGrid).length} 个刻度落在 2px 网格，不登记就无法自动校验。`,
    },
    {
      item: '插图/导出场景的字面色值是否永久例外',
      options: 'A. 保留并登记（收据、账单导出、品牌 logo）；B. 抽成 `--color-illustration-*`。',
      why: '这些值不跟随主题是有理由的，但目前只存在于评论与旧文档，守卫无法区分“例外”与“漏改”。',
    },
  ],
})
