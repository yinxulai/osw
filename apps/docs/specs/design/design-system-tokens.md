# 语义 token 清单与归位规则

> 本文是 [`design-system.md`](./design-system.md) 第二层与第三层的**执行细则**：
> 它回答三个问题——**现在有哪些 token**、**我手上这个字面值该归到哪**、
> **什么情况下才允许新增 token**。
>
> 上游数值与刻度映射不在本文——那是 [`design-token-mapping.md`](./design-token-mapping.md)。
> **色值的来源、用量与角色骨架**也不在本文——那是 [`design-system-colors.md`](./design-system-colors.md)。

## 范围与不做什么

- 本文**只做清单、归位与门槛**，不改 token 的值，也不替代组件规格。
- token 源码已从单一 `styles/index.css` 拆到 `packages/console/source/styles/tokens/`，
  `styles/index.css` 只保留 `@import`、基础层规则与动效。
- 字体、字号、颜色、圆角、阴影、页面壳间距与全局层级都以 `tokens/*.css` 为唯一权威。
- 普通组件内部的间距继续使用 Tailwind v4 的 4px 动态刻度（`--spacing: 0.25rem`），
  **不另造 `--spacing-*`**；只有跨页面共享的页面壳度量才进 `tokens/spacing.css`。
- 归位表只登记**仍存在的例外与规则**，不记录已经修完的历史计数。

## 0. 证据规则

沿用 [`design-token-mapping.md`](./design-token-mapping.md) §0 的三档标签：

| 标签 | 含义 |
| --- | --- |
| `[源码]` | 从本仓库或上游包的文件里读出的**原文** |
| `[文档]` | 上游官网文档页原文 |
| `[未核实]` | 抓不到、或上游已删除的概念——**不作为结论依据** |

---

## 1. token 定义在六个文件里，入口只有一个

`packages/console/source/styles/index.css` 只负责按顺序 `@import`；每一类 token 各有一个文件。
判断「这个 token 明暗会不会自动切」必须先看它在哪一层。

| 文件 | 层 | 内容 | 明暗行为 |
| --- | --- | --- | --- |
| `tokens/colors.css` | **A. `@theme inline`** | shadcn 语义色 **40 个** | **反向依赖** B 层的 HSL 通道，自身不含具体色值 |
| `tokens/colors.css` | **B. `:root` / `.dark`** | **40 个** HSL 通道变量（两边 key 集合完全一致） | **这里才是明暗切换真正发生的地方** |
| `tokens/colors.css` | **C. `@theme`** | **118 个**颜色 token（文本、状态、工作流、组件级） | **不自动切**：需要在 D 层逐条同名覆盖，或由 B 层派生 |
| `tokens/colors.css` | **D. `.dark`** | C 层的 **94 个**同名覆盖 | 未覆盖的 24 个有明确理由，见 §7 |
| `tokens/typography.css` | `@theme inline` + `@theme` + `@utility` | 3 个字体族、2 个字号档（含行高）、**23 个** `system-*` 排版类 | 明暗共用 |
| `tokens/radius.css` | `@theme inline` | 1 个基准 `--radius` + 6 档派生 + `--button-radius` | 明暗共用 |
| `tokens/elevation.css` | `:root` / `.dark` + `@theme inline` | `shadow-card` / `shadow-card-hover` 的运行值 + `--blur-panel` | 卡片阴影有暗色覆盖，毛玻璃强度共用 |
| `tokens/spacing.css` | `:root` + media query | 10 个页面壳语义间距；`--layout-page-gutter` 在 768 / 1536px 调整 | 明暗共用 |
| `tokens/layers.css` | `@theme` | 5 个全局 z 层 | 明暗共用 |
| `workflow.css` | 作用域覆写 | 工作流画布、节点面板、圆角还原与输入框外观 | 走颜色 token，自动随明暗切换 |

**A 层与 B 层的关系**：

```css
--color-background: hsl(var(--background));   /* A 层：只做引用 */
--background: 0 0% 98%;                        /* B 层：真正的值，:root */
--background: 0 0% 7%;                         /* B 层：真正的值，.dark */
```

A 层的 40 个 token **天生明暗双全，不需要也不应该在 D 层重复**。

**C 层是手工维护的**：新增一个 C 层颜色 token 而忘记在 D 层覆盖，会得到一个
「亮色下正确、暗色下沿用亮色值」的静默缺陷。机制与 checklist 见
[`design-system-theming.md`](./design-system-theming.md)。

**阴影必须走运行时变量**：Tailwind v4 会把 `@theme` 里 `--shadow-*` 的字面值内联进 utility，
所以 `elevation.css` 把值放在 `:root` / `.dark` 的 `--shadow-card-value`、`--shadow-card-hover-value`，
再经 `@theme inline` 引用。改 shadow token 时不要绕开这层间接引用，否则暗色覆盖不会生效。

---

## 2. 全清单：158 个颜色 token

颜色 token 总数 = A 层 40 个 + C 层 118 个 = **158 个**（`tokens/colors.css`）。

### 2.1 A + B 层：shadcn 语义色（40 个）

用途：**应用骨架层**。页面容器、画布、卡片、浮层、边框、默认文字色都走这一组。
新增组件时应**优先**在这里找，找不到再往 C 层看。

| 类别 | token（去掉 `--color-` 前缀） | 个数 |
| --- | --- | --- |
| 基础面 | `background` `foreground` `card` `card-foreground` `canvas` `popover` `popover-foreground` | 7 |
| 主/次/静音 | `primary` `primary-foreground` `secondary` `secondary-foreground` `muted` `muted-foreground` `accent` `accent-foreground` | 8 |
| 危险 | `destructive` `destructive-foreground` | 2 |
| 描边与焦点 | `border` `input` `ring` | 3 |
| 状态色 | `success` `success-foreground` `warning` `warning-foreground` `info` `info-foreground` | 6 |
| 凹槽 | `inset` | 1 |
| 侧栏 | `sidebar` `sidebar-foreground` `sidebar-primary` `sidebar-primary-foreground` `sidebar-accent` `sidebar-accent-foreground` `sidebar-border` `sidebar-ring` | 8 |
| 图表 | `chart-1` `chart-2` `chart-3` `chart-4` `chart-5` | 5 |

**`canvas` 与 `inset` 的分工**：

- `--inset` 是**外壳底色**（`AppLayout` 的 `main` 用 `bg-inset`），视觉上在整个内容面板之外。
- `--canvas` 是**内容画布**（滚动容器与 `PageHeader` 用 `bg-canvas`），比卡片低一档，用来托住卡片。
- 亮色保持「画布 97% < 卡片 100%」；暗色保持「画布 8% < 卡片 12%」。
- 三者形成清楚的三级：`inset`（外壳） → `canvas`（画布） → `card`（卡片，可带 `shadow-card`）。

**`chart-1..5` 已接入**：`pages/overview/components/trend-chart.tsx` 依次映射为
输入、输出、推理、缓存读取、缓存写入；亮暗各有一套 HSL 通道，不再有字面色值。

### 2.2 C 层：`@theme` 的 118 个颜色 token

按用途分十二类。**「谁可以用」**一列是本清单的执行价值所在：

| 类别 | 前缀 / 示例 | 个数 | 用途 | 谁可以用 |
| --- | --- | --- | --- | --- |
| **文本层级** | `text-primary` `text-secondary` `text-tertiary` `text-quaternary` `text-accent` `text-accent-secondary` `text-destructive` `text-success(-secondary)` `text-warning(-secondary)` `text-disabled` `text-inverted` | 13 | 文字色。四档层级是**唯一**允许表达文字轻重的通道 | 所有组件 |
| **底色** | `background-body` `background-default(-hover/-subtle/-dimmed/-dodge)` | 6 | 页面级底色台阶 | 所有组件 |
| **交互态** | `state-base-hover(-alt)` `state-base-active` `state-base-handle(-hover)` `state-accent-solid(-hover/-active)` `state-success-solid` `state-warning-solid(-hover)` `state-destructive-solid(-hover)` | 13 | hover / active / 手柄（滑块、拖拽） | 所有组件 |
| **工作流节点** | `workflow-block-bg` `-bg-hover` `-bg-transparent` `-border` `-border-highlight` `-parma-bg` | 6 | 画布上的节点卡面与端口 | **仅 `pages/router`** |
| **便签节点** | `workflow-node-note-bg` `-bg-hover` `-border` `-accent` | 4 | 便签节点底色、悬停、描边与图标强调色 | **仅 `pages/router`** |
| **工作流连线** | `workflow-link-line-{normal,normal-transparent,active,handle,success-active,success-handle,failure-active,failure-handle,failure-button-bg,error-active,error-handle}` | 11 | 连线与端点的运行状态 | **仅 `pages/router`** |
| **工作流画布** | `workflow-canvas-workflow-bg` `workflow-canvas-workflow-dot-color` | 2 | 画布底与网格点 | **仅 `pages/router`** |
| **组件级** | `components-*`（button 26 / input 9 / option-card 6 / panel 3 / actionbar 2 / tooltip-bg 1） | 47 | **组件自己的状态档位**。契约见 [`design-system-components.md`](./design-system-components.md) §5 | 只有对应组件 |
| **模块边界** | `module-border` | 1 | 卡片、浮窗等模块外轮廓的发丝线 | 所有组件（优先替代 `border-border` 做模块边框） |
| **搜索命中** | `search-match-bg` | 1 | 请求报文与日志搜索的命中高亮 | `pages/request-logs`、搜索高亮 |
| **分类色板** | `util-colors-{blue-brand-blue-brand,indigo-indigo,blue-blue,cyan-cyan,green-green,warning-warning,violet-violet,yellow-yellow,pink-pink}-500` | 9 | 节点图标色块、分类色条、路由连线与失败原因分类共用 | 节点图标 / 分类色 / 路由连线 / 失败原因 |
| **热力图** | `heat-0` … `heat-4` | 5 | 用量分布热力色阶 | **仅 `usage-heat-grid`** |

**合计 118 个**（13+6+13+6+4+11+2+47+1+1+9+5）。

**分类色没有另造 `categorical-*`**：`PROVIDER_COLORS`、`ERROR_COLORS`、路由分支色与节点图标
统一复用 `util-colors-*`。这组 9 色明暗共用，前景固定为白色图标或深色文字。

### 2.3 非颜色 token

#### 排版（`tokens/typography.css`）

| token / 类 | 值 | 说明 |
| --- | --- | --- |
| `--font-sans` | `'Geist Variable', sans-serif` | 界面主字体 |
| `--font-mono` | `"Source Code Pro", "SF Mono", "Fira Code", ui-monospace, …` | 代码与模型 id |
| `--font-heading` | `var(--font-sans)` | 复用主字体，不另立字体 |
| `--text-2xs` | `0.6875rem` / 行高 `1rem` | 11px 是界面字号下限 |
| `--text-compact` | `0.8125rem` / 行高 `1rem` | 13px 紧凑控件文本 |
| `system-{2xs,xs,sm,md,xl}-*` + `system-kbd` | 11 / 12 / 13 / 14 / 16px，行高 16 / 16 / 16 / 20 / 24px | 共 **23 个** `@utility`，全部在用 |

#### 圆角（`tokens/radius.css`）

见 §4；基准 `--radius` 与 `--button-radius: var(--radius)` 联动，不再有第二个独立基准。

#### 阴影与模糊（`tokens/elevation.css`）

| token | 用途 | 明暗行为 |
| --- | --- | --- |
| `--shadow-card-value` → `--shadow-card` | **卡片**的轻投影，补明度台阶的分离感 | `:root` 用冷黑短投影，`.dark` 用更深的黑投影 |
| `--shadow-card-hover-value` → `--shadow-card-hover` | 非模态浮窗、图标按钮等需要**加强一档**的卡片 | 同上，hover 值独立覆盖 |
| `--blur-panel` → `backdrop-blur-panel` | 浮层唯一的毛玻璃强度（5px） | 明暗共用 |

**层级策略**：

- **页面结构**：外层 `bg-inset` → 内容面板 `bg-canvas` → 卡片 `bg-card + shadow-card`。
- **弹出层（Select / Dropdown / Popover / Tooltip / Combobox）**：`bg-components-panel-bg-blur` +
  `0.5px` 边框 + `backdrop-blur-panel`，不再叠加阴影。
- **Dialog / Sheet / Drawer**：`bg-popover` 或 `bg-background`，由遮罩建立层级。
- 只有 `receipt-printer-preview`（插图）和 `pages/tray`（原生无边框窗口投影）保留字面阴影，
  属于登记例外。

#### 页面壳间距（`tokens/spacing.css`）

| token | 值 | 用途 |
| --- | --- | --- |
| `--layout-page-gutter` | 1rem；≥768px 1.5rem；≥1536px 2rem | 内容区左右留白与页头负外边距 |
| `--layout-page-padding-block` | 1.25rem | 内容区上下留白 |
| `--layout-page-stack-gap` | 1.25rem | `PageLayout` 区块间距 |
| `--layout-page-content-gap` | 1rem | `PageContent` 内容间距 |
| `--layout-shell-inset-block` | 0.5rem | 外壳上下内衬 |
| `--layout-shell-inset-start` | 0.25rem | 外壳左侧内衬 |
| `--layout-shell-inset-end` | 0.5rem | 外壳右侧内衬 |
| `--layout-header-padding-block` | 0.75rem | `PageHeader` 上下内边距 |
| `--layout-header-gap-inline` | 1rem | 页头标题组与操作组间距 |
| `--layout-header-gap-block` | 0.375rem | 页头换行后的行间距 |

使用方式：`px-(--layout-page-gutter)`、`gap-(--layout-page-stack-gap)`。
普通组件内部（`gap-2`、`p-3` 等）继续走 Tailwind 4px 动态刻度，不另造变量。

#### 全局层级（`tokens/layers.css`）

| token | 值 | Tailwind 类 | 谁在用 |
| --- | --- | --- | --- |
| `--z-index-content` | 10 | `z-content` | `AppLayout` 内容容器 |
| `--z-index-sticky` | 20 | `z-sticky` | 粘性表头、右上角浮层控件 |
| `--z-index-page-header` | 25 | `z-page-header` | `PageHeader` |
| `--z-index-sidebar` | 30 | `z-sidebar` | `AppLayout` 侧栏 |
| `--z-index-floating` | 40 | `z-floating` | `model-test-panel`、工作流画布底部 dock |
| `--z-index-portal` | 50 | `z-portal` | Dialog / Sheet / Drawer / Popover / Dropdown / Select / Tooltip / Combobox / Toast |

**局部 z 层例外**：工作流节点内部、打印机插图（机身 / 纸张 / 出纸口）、日历格子等
只在自身隔离的堆叠上下文内使用数值类（如 `z-10`、`z-30`、`z-50`），不参与全局层级，
不需要也不应该映射到上述六档。`node-handle` 的拖拽热区使用 `z-1`，同样属于组件内部层。

---

## 3. 归位规则与现存例外

### 3.1 计数口径（可复现）

```bash
cd packages/console/source
# 十六进制 / rgb 字面色值（含注释与测试夹具）
rg -n '#[0-9a-fA-F]{3,8}\b|rgba?\(' --glob '*.{ts,tsx}' .
# Tailwind 调色板类名（应为 0）
rg -n '\b(text|bg|border|ring|from|to|via|fill|stroke)-(zinc|slate|gray|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-[0-9]{2,3}\b' --glob '*.{ts,tsx}' .
```

### 3.2 本轮已完成的归位

| 原问题 | 现在 |
| --- | --- |
| 页面底色与侧栏同色、内容区和外容器无区分 | 外壳 `bg-inset`、内容面板 `bg-canvas`、卡片 `bg-card + shadow-card`，新增 A/B 层 `--color-canvas` |
| `text-[13px]` 散落在控件里 | 全部改为 `text-compact`；`text-[13px]` 在生产代码中为 **0 处** |
| `backdrop-blur-[5px]` 重复 11 处 | 全部改为 `backdrop-blur-panel`；任意模糊值在生产代码中为 **0 处** |
| 圆角 2px / 5px / 7px / 15px 等即兴值 | 2/4/5/7px 归位到 `rounded-sm/md/lg`；只剩导出画布 24px 与节点共心 15px 两例（§4.4） |
| `z-70 / z-50 / z-40 …` 全局混用 | 全局浮层与结构层统一到 5 个 `z-*` token；仅插图与组件局部堆叠保留数字 |
| 趋势图 4 个字面色 + 1 个 success | 5 条系列全部走 `chart-1..5` |
| 供应商 / 失败原因 / 分支色使用 Tailwind 调色板 | 全部复用 `util-colors-*`；生产代码调色板类名 **0 处** |
| 便签节点使用 `amber-*` 且写 `dark:` 变体 | 新增 `workflow-node-note-*` 4 个 token，组件不再写 `dark:` 色值 |
| 请求记录搜索命中用 `amber-*` + `dark:` | 统一为 `search-match-bg`（亮暗在 D 层覆盖） |
| 页面壳间距散落在 `layout.tsx` 的 `px-6 py-5 gap-5` | 抽为 10 个 `--layout-*` 变量，768 / 1536px 自动调整 gutter |
| 卡片没有层次、浮窗与卡片混淆 | 卡片 `shadow-card`；测试浮窗 `shadow-card-hover`；弹出层仍用毛玻璃 + 0.5px 边 |
| `--button-radius` 与 `--radius` 各自为政 | `--button-radius: var(--radius)`，改基准圆角一次全局生效 |

### 3.3 合法例外（保留字面值，但必须在代码里说明）

| 例外类 | 判据 | 涉及 |
| --- | --- | --- |
| **导出场景层** | 颜色 / 字号 / 字距是**导出产物（PNG）的一部分**，不随应用主题变化 | `bill-export-scene.tsx` 的渐变底板与 24px 画布圆角；`bill-content.tsx` 的印章红、票据字号与字距 |
| **插图场景** | 画的是**一个物件**（打印机、纸张、机身、LED、出纸口），颜色属于材质与场景 | `receipt-printer-preview/*`、`receipt-controls.tsx`、`pages/tray/page.tsx` 的窗口投影 |
| **品牌资产** | 商标 / logo 的固有颜色，且没有对应的 UI 语义 | `provider-icon.tsx` 的渐变 stop |
| **二维码** | 必须固定为二值高对比位图，不能跟随主题 | `pages/overview/lib/bill-receipt.ts` 的 `color.dark / light` |
| **库内部约定** | 值出现在属性选择器里，用于匹配第三方库生成的 DOM 属性 | `components/ui/chart.tsx` 的 `[stroke='#ccc']` / `[stroke='#fff']` |
| **注释与测试夹具** | 不是运行时样式 | `checkbox.tsx` 的说明注释、各测试文件期望值 |

**规则**：这六类不构成缺陷，但**新增时必须留一行注释说明属于哪一类**。

### 3.4 任意值：现在还剩什么

| 口径 | 剩余 | 全部位置 |
| --- | --- | --- |
| `text-[Npx]` | **0** | — |
| `backdrop-blur-[Npx]` | **0** | — |
| `rounded-[Npx]` | **3** | `bill-export-scene.tsx` 24px（导出）、`workflow-node.tsx` 15px ×2（共心圆角） |
| `tracking-[…]` / `tracking-wide` | **5** | 账单票据与打印机插图，均为导出 / 插图例外 |
| `[0.625rem]` 等任意 rem | **7** | 全部在 `bill-content.tsx`（导出场景） |
| `border-[0.5px]` | 多个 | **发丝线**，是有意的半像素描边，等价于 Carbon 的 hairline，不属于待归位项 |

**普通界面里已经没有即兴字号、即兴模糊、调色板类名与视觉命名的字面色值。**

---

## 4. 圆角体系

### 4.1 现状：单一基准派生

`tokens/radius.css`：

| token | 定义 | 实际值 | 对应 Tailwind 类 |
| --- | --- | --- | --- |
| `--radius` | `0.375rem`（基准） | **6px** | — |
| `--button-radius` | `var(--radius)` | **6px**（跟随基准） | `button { border-radius }` |
| `--radius-sm` | `calc(var(--radius) - 4px)` | **2px** | `rounded-sm` |
| `--radius-md` | `calc(var(--radius) - 2px)` | **4px** | `rounded-md` |
| `--radius-lg` | `var(--radius)` | **6px** | `rounded-lg` |
| `--radius-xl` | `calc(var(--radius) + 4px)` | **10px** | `rounded-xl` |
| `--radius-2xl` | `calc(var(--radius) * 1.8)` | **10.8px** | `rounded-2xl` |
| `--radius-3xl` | `calc(var(--radius) * 2.2)` | **13.2px** | `rounded-3xl` |
| `--radius-4xl` | `calc(var(--radius) * 2.6)` | **15.6px** | `rounded-4xl` |

改 `--radius` 一处即可整体调整圆角手感，按钮圆角随之联动。
`2xl/3xl/4xl` 仍是乘法派生，非整数；需要精确值时用 `calc` 的语义，不要假装是整数档。

### 4.2 作用域还原：`workflow-ui-surface`

`workflow.css` 在 `.workflow-ui-surface` 作用域内把工作流上游的圆角刻度还原：

| 类（在 `workflow-ui-surface` 内） | 还原值 | 默认（本仓） |
| --- | --- | --- |
| `rounded-md` | 6px | 4px |
| `rounded-lg` | 8px | 6px |
| `rounded-xl` | 12px | 10px |
| `rounded-2xl` | 16px | 10.8px |
| `rounded-t-2xl` | 顶部 16px | — |

工作流画布、节点面板、测试抽屉各自携带这个作用域；浮层被 portal 到 `body` 时，
**必须把 `workflow-ui-surface` 挂在浮层元素自己身上**，否则脱离作用域、算出错误的像素。

### 4.3 任意圆角全部处置完毕

- 原 2px / 4px / 5px / 7px 的即兴值已归位到 `rounded-sm` / `rounded-md` / `rounded-lg`。
- 剩余 3 处：`bill-export-scene.tsx` 的 24px（导出产物固定尺寸）与
  `workflow-node.tsx` 的 15px ×2（共心圆角）。
- `rounded-[min(...)]` / `rounded-[calc(...)]` / `rounded-[inherit]` 属于计算值或继承，
  不是离散刻度越界，不在归位范围内。

### 4.4 共心圆角规则（为什么 15px 是对的）

`workflow-node.tsx` 的结构是**外层容器 `rounded-2xl`（在 `workflow-ui-surface` 内还原为 16px）
+ 1px 边框，内层 `rounded-[15px]`**。

**16 − 1 = 15**：内层比外层小一个边框宽度，两条弧才**共心**，边框在四角粗细均匀。
这是正确实现，不是刻度越界。规则：

| 场景 | 做法 |
| --- | --- |
| 有边框的嵌套圆角 | 内层 = 外层 − 边框宽度；**必须留注释写出这个减法** |
| 无边框的嵌套 | 内层取同一档或相邻档，不要做减法 |

---

## 5. `components-*` 与组件的关系

`components-*` 是**组件自己的状态档位**，不是通用色板。边界规则：

| 规则 | 说明 |
| --- | --- |
| **一个前缀只服务一个组件** | `components-button-*` 只允许按钮组件使用；别的组件要用按钮外观，就渲染 `<Button>` |
| **通道命名固定** | `-bg` / `-bg-hover` / `-bg-active` / `-text` / `-border` / `-border-hover`；禁用态使用共享 `components-button-disabled-{bg,text,border}` |
| **变体名进前缀** | `components-button-{primary,secondary,tertiary,ghost,destructive-ghost}-*` |
| **形状类语义** | `components-option-card-option-{bg,border}-{hover,selected}-…` 用交互态做后缀，不用颜色词 |
| **不许跨组件借用** | 需要「和某个组件一样」时，要么用该组件，要么走 `state-*` / `text-*` 这类通用层 |

现状、缺口与新增流程见 [`design-system-components.md`](./design-system-components.md) §5。

---

## 6. 什么时候才允许新增 token

**门槛（四条全过才新增）**：

| # | 条件 | 反例（不满足） |
| --- | --- | --- |
| 1 | **现有 token 里没有任何一个能表达同一语义** | 「我想要一个比 `text-tertiary` 稍淡的」→ 用 `text-quaternary` |
| 2 | **它是语义的，不是视觉的** | `gray-400` ❌ / `text-quaternary` ✅ / `module-border` ✅ |
| 3 | **它会在两个以上位置被用到**（或属于已存在的 token 族补格） | 单点使用 → 就地写类名 |
| 4 | **明暗两套都能给出值**（颜色）；必须同时写 `@theme` 与 `.dark`，或注明由 B 层派生 / 明暗共用 | 给不出暗色值 → 它不该是 token |

**附加约束**：

- 不为了消除任意像素而新增刻度；任意值优先归位到现有档。
- 不新增视觉命名色。要表达「红色」就用 `destructive` / `text-destructive`。
- 页面壳间距、z 层、阴影、模糊这类跨页面共享的度量，必须进对应 `tokens/*.css`，不要在组件里写魔数。
- 新增后同步：token 文件 → `.dark` 覆盖（如需要）→ 本文 §2 清单 → 使用处。

### 本轮已经落地的 token

| token / 族 | 来源 |
| --- | --- |
| `--color-canvas`（A + B 层） | 内容画布与外壳、卡片的层级分离 |
| `--text-compact` + `--text-compact--line-height` | 13px 紧凑控件文本，替代 25 处 `text-[13px]` |
| `--blur-panel` | 浮层毛玻璃唯一强度，替代 11 处 `backdrop-blur-[5px]` |
| `--shadow-card` / `--shadow-card-hover` | 卡片轻投影与浮窗强化档，含暗色运行值 |
| `workflow-node-note-*`（4 个） | 便签节点底色、悬停、描边、强调色 |
| `search-match-bg` | 请求记录搜索命中高亮 |
| `--layout-page-*` / `--layout-shell-*` / `--layout-header-*`（10 个） | 页面壳间距与断点 gutter |
| `--z-index-*`（6 个） | 全局语义层级 |
| `--button-radius: var(--radius)` | 与圆角基准联动 |
| `--color-components-button-*-bg-active`（5 个） | 五个变体的按下态；`primary` 由 B 层派生，其余有 `.dark` 覆盖 |
| `--color-components-button-disabled-{bg,text,border}`（3 个） | 五个变体共享的禁用三通道，替代 `disabled:opacity-50` |

Button 的键盘焦点复用现有 `state-accent-solid` / `state-destructive-solid`，以 2px 环 + 2px offset 统一表达，不另建组件 token。

### 仍登记、尚未实施的候选

来源：[`design-token-mapping.md`](./design-token-mapping.md) §7 与
[`design-system-components.md`](./design-system-components.md) §5.3。

| 候选 | 依据 | 判断 |
| --- | --- | --- |
| 按钮 `loading` / `selected` / 独立 `icon-color` | 状态矩阵剩余缺口 | `loading` 先补 prop 契约；后两者等真实调用点出现后再决定 token |
| 触控目标下限 | 桌面以鼠标为主，44px 只在粗指针下需要 | 暂不新增全局 token |

---

## 7. 明暗覆盖的机械核算

机制与 checklist 在 [`design-system-theming.md`](./design-system-theming.md)；
这里只给用于判断 token 是否「双全」的核算结果。

| 核算 | 结果 |
| --- | --- |
| A 层 `@theme inline` 颜色引用 | **40 个** |
| B 层 `:root` 与 `.dark` 的 key 集合 | **各 40 个，完全一致**（`diff` 无差异）→ A 层 40 个自动双全 |
| C 层 `@theme` 颜色 token | **118 个** |
| D 层 `.dark` 覆盖 | **94 个** |
| **未覆盖** | **24 个**：14 个派生自 `--primary` / `--primary-foreground`（B 层已切）+ 9 个 `util-colors-*`（明暗共用）+ 1 个 `workflow-node-note-accent`（明暗共用） |

**24 个未覆盖全部有正当理由**，当前覆盖是完整的。

---

## 8. 证据来源与复现命令

| 来源 | 路径 / 命令 | 用于 |
| --- | --- | --- |
| 颜色 token | `packages/console/source/styles/tokens/colors.css` | §1、§2、§7 |
| 排版 token | `packages/console/source/styles/tokens/typography.css` | §2.3、§3 |
| 圆角 token | `packages/console/source/styles/tokens/radius.css` | §4.1 |
| 阴影与模糊 | `packages/console/source/styles/tokens/elevation.css` | §2.3、§7 |
| 页面壳间距 | `packages/console/source/styles/tokens/spacing.css` | §2.3 |
| 全局层级 | `packages/console/source/styles/tokens/layers.css` | §2.3 |
| 工作流作用域 | `packages/console/source/styles/workflow.css` | §4.2 |
| 入口与基础层 | `packages/console/source/styles/index.css` | §1 |

```bash
cd packages/console/source/styles/tokens
# C 层 token（@theme）
sed -n '/^@theme {/,/^}/p' colors.css | rg -o '^\s+--[a-z0-9-]+' | tr -d ' ' | sort > /tmp/theme.txt
# D 层覆盖（第二个 @layer base 里的 .dark）
awk '/^@layer base/{n++} n==2' colors.css | rg -o '^\s+--[a-z0-9-]+' | tr -d ' ' | sort > /tmp/dark.txt
# 只在 C 层、未在 D 层覆盖的
comm -23 /tmp/theme.txt /tmp/dark.txt
```

---

## 9. 未核实项

| 项 | 状态 | 为什么 |
| --- | --- | --- |
| **`2xl/3xl/4xl` 非整数圆角是否存在像素取整问题** | `[未核实]` | 需要在 1x / 1.25x / 1.5x 缩放下实测；本文只陈述值是非整数 |
| **`util-colors-*` 的 9 个色值是否有上游依据** | `[未核实]` | `colors.css` 注释只写明「节点图标与分类色共用，明暗共用同一组值」，未标上游来源 |
| **暗色四级文本在 canvas / inset / 浮层上的逐处对比度** | `[未核实]` | 抽取脚本按「对卡片」计算；实际背景随页面位置变化，需要逐页抽测 |
| **票据导出与打印机插图在真实导出链路上的表现** | 已人工登记 | 这些场景固定按产物配色，不参与主题切换；仍建议每次改动后导出一次复核 |
