# 设计系统刻度映射：Carbon / Fluent 2 / Primer → osw 的 `@theme`

> 本文承接 [`design-system.md`](./design-system.md)（PR #123）的第二层——
> **「刻度与状态层 = 采用成熟系统的数值」**。
>
> 那份文档回答了「**借谁、借什么**」；这份回答「**借来的每一个数字，落在我们哪一档；我们缺哪一格**」。
> 它是映射表，不是迁移计划；本轮已经按这张表完成可落地的 token 与引用收敛。
>
> **本文在整套文档里的位置**：上游数值的**唯一证据来源**。`[源码]` / `[文档]` / `[未核实]`
> 三档标签由本文 §0 定义，§8 是版本与抓取路径的**唯一登记处**，§9 是上游侧的未核实项。
> 各分册（[`design-system-tokens.md`](./design-system-tokens.md)、
> [`design-system-components.md`](./design-system-components.md)、
> [`design-system-accessibility.md`](./design-system-accessibility.md)、
> [`design-system-typography.md`](./design-system-typography.md)、
> [`design-system-icons.md`](./design-system-icons.md)、
> [`design-system-data-display.md`](./design-system-data-display.md)、
> [`design-system-copy.md`](./design-system-copy.md)、
> [`design-system-theming.md`](./design-system-theming.md)、
> [`design-system-colors.md`](./design-system-colors.md)）**只引用本文的数值，不重复论证**；
> 它们各自末尾的「未核实」节只登记**本文没有覆盖的那些**。
> 文档地图见 [`design-system.md`](./design-system.md) §文档地图。

## 范围与不做什么

- 本文的主结论仍是上游刻度映射；本轮落地结果记录在 `packages/console/source/styles/tokens/*.css` 与 `styles/index.css`。
- 工作对象是 `packages/console/source/styles/tokens/*.css` 中的 `@theme`、页面壳度量、阴影与 `components-*` 语义 token。
- issue #124 的第 4 项交付（真实页面的**规范符合度体检**）是独立交付物，**不在本文**。
- **本文不写入任何未经核实的数值**；核实不到的一律标 `[未核实]` 并列进 §9。

## 0. 证据规则

每个引用都带来源标签：

| 标签 | 含义 |
| --- | --- |
| `[源码]` | 从 npm 包或上游仓库文件读出的**原文**（本文的间距/字号/层级/控件高度全部是这一类） |
| `[文档]` | 上游官网文档页原文 |
| `[未核实]` | 抓不到、或上游已删除的概念——**不作为结论依据** |

版本与抓取路径见 §8。

---

## 1. osw 现状（实测基线）

以下全部由 `rg` 在 `packages/console/source` 上直接统计得出，可复现。

### 1.1 任意像素：从 78 处收敛到 31 处

| 属性 | 剩余 | 取值 | 处置 |
| --- | ---: | --- | --- |
| 字号 `text-[Npx]` | 0 | — | 全部归位到 `text-compact` / `system-*` / `text-*` |
| 模糊 `backdrop-blur-[Npx]` | 0 | — | 全部改为 `backdrop-blur-panel` |
| 圆角 `rounded-[Npx]` | 3 | 24px×1、15px×2 | 账单导出画布（24px）与工作流共心圆角（16px − 1px） |
| 发丝线 `[0.5px]` | 23 | `border` / `ring` / `inset-ring` | 有意保留的半像素描边，不是刻度越界 |
| 容器查询阈值 | 2 | 176px、200px | `@min-[…]` / `@max-[…]` 容器断点，不是间距 |
| 图表边线 | 1 | 1.5px | Recharts 指示线的视觉常量 |
| 场景模糊 | 2 | 30px、6px | 账单导出背景与打印机插图投影，属于登记例外 |

**结论**：普通界面已经没有任意字号、任意模糊、任意间距与调色板类名。
剩余值都属于发丝线、容器断点或导出 / 插图场景。

### 1.2 `@theme` 现状

| 项 | 现状 |
| --- | --- |
| `--spacing-*` | **0 个**；普通组件继续用 Tailwind v4 的 4px 动态刻度，页面壳另设 **10 个** `--layout-*` 语义间距 |
| `--text-*` | **2 个**：`--text-2xs`（11px / 16px）与 `--text-compact`（13px / 16px），都带显式行高 |
| `--shadow-*` | **2 个**：`--shadow-card`、`--shadow-card-hover`，经 `:root` / `.dark` 运行值间接引用，避免 Tailwind 内联 |
| `--radius-*` | 由单一 `--radius: 0.375rem`(6px) 派生 sm 2 / md 4 / lg 6 / xl 10px，另有 2xl≈10.8 / 3xl≈13.2 / 4xl≈15.6px |
| `components-button-*` | **26 个**：5 个变体的 rest / hover / active，共享 disabled 三通道，以及边框与文字档 |
| 颜色 | **158 个**：A 层 40 + C 层 118；B 层 40 对 HSL 通道，C 层有 94 个 `.dark` 显式覆盖、24 个由 B 层派生或登记共用 |
| 模糊 | `--blur-panel: 5px`，浮层唯一毛玻璃强度 |
| z 层 | **6 个**语义 token：`content=10`、`sticky=20`、`page-header=25`、`sidebar=30`、`floating=40`、`portal=50` |

### 1.3 实际在用的字号（按类名统计）

| 类 | 处数 | 实际字号 |
| --- | --- | --- |
| `text-sm` | 31 | 14px（Tailwind 默认） |
| `text-xs` | 36 | 12px |
| `text-compact` | 30 | 13px（osw 紧凑控件档） |
| `text-base` | 9 | 16px |
| `text-2xs` | 4 | 11px（osw 自定义） |
| `text-2xl` | 2 | 24px |
| `text-[Npx]` | **0** | 已全部归位 |

另有 osw 自己的实用类阶梯 `system-{2xs,xs,sm,md,xl}-*`（`styles/tokens/typography.css`）：
**11 / 12 / 13 / 14 / 16 px**，行高 16 / 16 / 16 / 20 / 24px；**23 个 utility 全部在用**。

### 1.4 实际在用的控件高度

`h-8`×51、`h-9`×15、`h-7`×13、`h-11`×8、`h-10`×5、`h-12`×1；
按钮自身的尺寸档（`button.tsx`）：`xs` h-6(24) / `sm` h-7(28) / `default` h-8(32) / `lg` h-9(36) / `icon*` size-6/7/8/9。

---

## 2. 间距刻度：Carbon `spacing-01..13` → osw

### 2.1 Carbon 的 13 档（`[源码]`）

来源：`@carbon/layout@11.62.0` → `js/generated/layout-tokens.js`、`scss/generated/_spacing.scss`。

| Carbon | 值 | | Carbon | 值 |
| --- | --- | --- | --- | --- |
| `spacing-01` | 0.125rem = **2px** | | `spacing-08` | 2.5rem = **40px** |
| `spacing-02` | 0.25rem = **4px** | | `spacing-09` | 3rem = **48px** |
| `spacing-03` | 0.5rem = **8px** | | `spacing-10` | 4rem = **64px** |
| `spacing-04` | 0.75rem = **12px** | | `spacing-11` | 5rem = **80px** |
| `spacing-05` | 1rem = **16px** | | `spacing-12` | 6rem = **96px** |
| `spacing-06` | 1.5rem = **24px** | | `spacing-13` | 10rem = **160px** |
| `spacing-07` | 2rem = **32px** | | | |

### 2.2 映射表：Carbon 13 档 → Tailwind 动态刻度

Tailwind v4 的间距是 `--spacing: 0.25rem` 的**动态倍数刻度**（`p-<number>` 即 `number × 4px`）`[源码]`。

| Carbon | 值 | Tailwind 类 | 有档？ |
| --- | --- | --- | --- |
| `spacing-01` | 2px | `*-0.5` | ✅ |
| `spacing-02` | 4px | `*-1` | ✅ |
| `spacing-03` | 8px | `*-2` | ✅ |
| `spacing-04` | 12px | `*-3` | ✅ |
| `spacing-05` | 16px | `*-4` | ✅ |
| `spacing-06` | 24px | `*-6` | ✅ |
| `spacing-07` | 32px | `*-8` | ✅ |
| `spacing-08` | 40px | `*-10` | ✅ |
| `spacing-09` | 48px | `*-12` | ✅ |
| `spacing-10` | 64px | `*-16` | ✅ |
| `spacing-11` | 80px | `*-20` | ✅ |
| `spacing-12` | 96px | `*-24` | ✅ |
| `spacing-13` | 160px | `*-40` | ✅ |

**缺档：0。** Carbon 的 13 档全部能用 Tailwind 动态刻度表示，**不需要新增 `--spacing-*`**。
跨页面共享的页面壳度量已经独立收进 `tokens/spacing.css` 的 10 个 `--layout-*` 变量；
它们表达的是页面结构，而不是另一套通用间距刻度。

**「多余」的档**：Tailwind 动态刻度还包含 Carbon 没有的档位——
`0`（`*-0`）、非 4px 倍数（`*-0.5`=2px、`*-1.5`=6px、`*-2.5`=10px、`*-3.5`=14px）。
这些**不是缺陷**，但要限定用途，否则就会出现「5px / 3px / 9px」这种即兴值：

| 多余档 | 值 | 允许的用途 |
| --- | --- | --- |
| `*-0.5` | 2px | 仅允许用于 **1px 视觉缝隙**（图标与文字的贴合、描边内缩）与 1px 边框的视觉补偿 |
| `*-1.5` | 6px | 仅允许用于图标与段落的水平间隙 |
| `*-2.5` / `*-3.5` | 10 / 14px | **不允许**用于布局间距；只允许出现在图标尺寸（`size-2.5` / `size-3.5`）上 |

### 2.3 拆分前 78 处任意像素的归位表（已执行）

本轮执行后，普通界面的任意字号与任意模糊均已清零；下表保留每条原值的映射依据。
当前只剩 3 处圆角、23 处发丝线、2 处容器断点、1 处图表边线和 2 处场景模糊，见 §1.1。

| 任意值 | 处数 | 实测用途 | 归位 | 说明 |
| --- | --- | --- | --- | --- |
| `[13px]` | 25 | 字号（`text-[13px]`） | → **§3 的 13px 档** | 不是间距问题 |
| `[5px]` | 14 | 模糊（`backdrop-blur-[5px]`×11）+ 圆角 `rounded-[5px]`×3 | 模糊 → §5 的浮层模糊 token；圆角 5 → `rounded-md`(4px) | 5px 不在 Carbon 任何一档 |
| `[2px]` | 8 | `rounded-[2px]`×6 + `w-[2px]` + `py-[2px]` | 圆角 → `rounded-sm`(2px) ✅；间距 → `*-0.5` ✅（= Carbon `spacing-01`） | **有现成档** |
| `[3px]` | 7 | `ring-[3px]`×4 + `p-[3px]`×2 + `rounded-br-[3px]`×1 | 焦点环 → 统一到 2px（Primer 焦点环宽度 `[源码]`）；`p-[3px]` → `p-0.5` 或 `p-1` | 3px 无档 |
| `[12px]` | 4 | 字号 `text-[12px]` | → `text-xs`（12px，已有） | 直接改名 |
| `[4px]` | 3 | `rounded-[4px]` | → `rounded-md`(4px) ✅ | 有现成档 |
| `[9px]` | 2 | `left-[9px]` / `right-[9px]` | → `*-2`(8px) 或 `*-2.5`(10px) | 9px 无档，归 8px |
| `[24px]` | 2 | `rounded-[24px]` + `w-[24px]` | 宽 → `w-6` ✅（= Carbon `spacing-06`）；圆角 24 → 见 §6 | |
| `[21px]` | 2 | `left-[21px]` / `right-[21px]` | → `*-5`(20px) | 21px 无档，归 20px |
| `[15px]` | 2 | `rounded-[15px]` | → `rounded-4xl`(15.6px) 或补档 | 离散圆角缺档 |
| `[14px]` | 2 | `h-[14px]` + `text-[14px]` | `h-3.5`(14px) ✅；字号 → `text-sm`(14px) | 有现成档 |
| `[7px]` `[6px]` `[96px]` `[32px]` `[30px]` `[100px]` `[320px]` | 各 1 | 圆角 / `min-w-[96px]` / `w-[32px]` / 模糊 / `w-[100px]` / `min-w-[320px]` | 96 → `min-w-24` ✅；32 → `w-8` ✅；100 → `w-25` ✅；320 → `w-80` ✅ | **全部有动态档** |

**间距部分的结论**：**没有缺档**。13 处真·间距**全部**能用已有的动态刻度归位（`0.5 / 1 / 2 / 3 / 3.5 / 6 / 8 / 24 / 25 / 80`）。
真正的缺口在**离散刻度**（字号、圆角）上，见 §3 与 §6。

---

## 3. 字号阶梯：Carbon Type Set / Fluent ramp / Primer → osw

### 3.1 三家上游的字号（`[源码]`）

**Carbon**：`@carbon/type@11.70.0` → `scss/_scale.scss` 的 `$type-scale` 由公式生成，step1=12px 起、递增到 92px：

| step | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 12 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| px | 12 | 14 | 16 | 18 | 20 | 24 | 28 | 32 | 36 | 42 | 54 |

命名档（`scss/_styles.scss`，step 为实测）：`label-01`/`helper-text-01`/`code-01`/`caption-01` = **12**；
`body-01`/`heading-01`/`code-02`/`caption-02` = **14**；
`body-02`/`heading-02` = **16**；`productive-heading-03` = **20**；`04` = **28**；`05` = **32**；`06` = **42**；`07` = **54**。

**Fluent 2**：`@fluentui/tokens@1.0.0-alpha.24` → `lib/global/fonts.js`：

| token | px / 行高 |
| --- | --- |
| `fontSizeBase100`（caption2） | 10 / 14 |
| `fontSizeBase200`（caption1） | **12** / 16 |
| `fontSizeBase300`（body1） | **14** / 20 |
| `fontSizeBase400`（body2 / subtitle2） | **16** / 22 |
| `fontSizeBase500`（subtitle1） | **20** / 28 |
| `fontSizeBase600`（title3） | **24** / 32 |
| `fontSizeHero700`（title2） | 28 / 36 |
| `fontSizeHero800`（title1） | 32 / 40 |
| `fontSizeHero900`（largeTitle） | 40 / 52 |
| `fontSizeHero1000`（display） | 68 / 92 |

**Primer**：`@primer/primitives@11.10.0` → `src/tokens/base/typography/typography.json5`：
`xs` 12 / `sm` 14 / `md` 16 / `lg` 20 / `xl` 32 / `2xl` 40。

### 3.2 现状落档与缺口

osw 能用的档 = Tailwind 默认 `--text-*` `[源码]`（xs 12 / sm 14 / base 16 / lg 18 / xl 20 / 2xl 24 …）**+** osw 自己的 `--text-2xs`(11)。

| osw 档 | px | 现状用例 | Carbon | Fluent | Primer |
| --- | --- | --- | --- | --- | --- |
| `text-2xs` | **11** | 4 | ✗（Carbon 最小 12） | ✗（最接近 caption2 = 10） | ✗（最小 12） |
| `text-xs` | **12** | 36 | `label-01` = 12 | `caption1` = 12 | `xs` = 12 |
| `text-compact` | **13** | 30 处紧凑控件文本 + `system-sm-*` | ✗ | ✗ | ✗ |
| `text-sm` | **14** | 31 | `body-01` = 14 | `body1` = 14 | `sm` = 14 |
| `text-base` | **16** | 9 | `heading-02` = 16 | `body2` = 16 | `md` = 16 |
| `text-xl` | **20** | 0（可用） | `productive-heading-03` = 20 | `subtitle1` = 20 | `lg` = 20 |
| `text-2xl` | **24** | 2 | ✗（下一档 28） | `title3` = 24 | ✗（`xl` = 32） |

**原缺口只有一格：13px，现已落为 `--text-compact`。** 这一格是**三家成熟系统都没有的**——
Carbon 从 12 直接跳 14，Fluent/Primer 同样没有 13。
它在我们这里是高频字号（本轮归位后 30 处 `text-compact` + 整套 `system-sm-*` 实用类）。

**行高**不需另立：Tailwind 默认行高（12→16、14→20、16→24）与 osw `system-*` 实用类的行高**逐档一致**，13px 取 16px（与 11/12 同一条 16px 基线）。

### 3.3 已落地的 `--text-*` 阶梯

**不重定义 Tailwind 已有的名字**（否则 68 处 `text-sm`、12 处 `text-base` 会静默漂移），只补缺的那一格：

| token | size / 行高 | 来源 | 处置 |
| --- | --- | --- | --- |
| `--text-2xs` | 11 / 16 | osw 品牌层（上游 10 → 11，注释已说明理由） | 保留 |
| `--text-xs` | 12 / 16 | Tailwind 默认 = Carbon `label-01` = Primer `xs` = Fluent `caption1` | 保留 |
| `--text-compact` | **13 / 16** | **osw 品牌层——三家都没有** | **已新增并接入**，见 §7 |
| `--text-sm` | 14 / 20 | Tailwind 默认 = Carbon `body-01` = Primer `sm` = Fluent `body1` | 保留 |
| `--text-base` | 16 / 24 | Tailwind 默认 = Carbon `heading-02` = Primer `md` = Fluent `body2` | 保留 |
| `--text-xl` | 20 / 28 | Tailwind 默认 = Carbon `productive-heading-03` = Primer `lg` | 保留，按需使用 |
| `--text-2xl` | 24 / 32 | Tailwind 默认 ≈ Fluent `title3` | 保留 |

> 命名「compact」而不是「13px」：延续仓库既有的**用途语义**约定。
> 原 25 处 `text-[13px]` 全部出现在**控件与浮层**里（按钮根字号、菜单项、Popover/Dropdown 内容），
> 所以 13px 的语义就是「紧凑控件文本」；其中大部分随本轮收敛到 `text-compact`，表格类仍可用 `system-sm-*`。
>
> **备选方案（不推荐，登记备查）**：把 Tailwind 的 `--text-sm` 直接覆盖成 13px。
> 代价是把 68 处 `text-sm` 从 14px 拉到 13px，属于一次独立的视觉迁移，**不应夹在这份映射里做**。

---

## 4. 密度：Fluent control height / Carbon size → osw 控件高度

### 4.1 上游的控件高度

**Primer**（`[源码]`，`src/tokens/functional/size/size.json5`）——**唯一把控件高度写成 token 的一家**：

| 档 | 高度 | 说明 |
| --- | --- | --- |
| `control.xsmall` | **24px** | 密集 UI |
| `control.small` | **28px** | 密集 UI |
| `control.medium` | **32px** | 标准表单 |
| `control.large` | **40px** | 强调 CTA |
| `control.xlarge` | **48px** | 强调 CTA |
| `control.minTarget.fine` | **16px** | 细指针（鼠标）最小可点 |
| `control.minTarget.coarse` | **44px** | 粗指针（触控）最小可点 |

**Carbon**（`[源码]`，`@carbon/layout@11.62.0`）：没有「控件高度」token，只有通用尺寸刻度
`size-xs` 24 / `size-sm` 32 / `size-md` 40 / `size-lg` 48 / `size-xl` 64 / `size-2xl` 80px；
`@carbon/react` v11 用**组件的 `size` prop** 表达密度（v10 的 `short/medium/tall` 三档在 `carbon@main` 源码里已无对应 token，见 §9）。

**Fluent 2**：`@fluentui/tokens` 里**没有**控件高度 token（`lib/global/fonts.js`、`spacings.js` 均无 `controlHeight` 一类键）。
Fluent v9 的按钮高度由 `spacing + lineHeight` 合成（`react-button/library/.../useButtonStyles.styles.ts` 实测），不是固定 token。
官网常见的 24 / 32 / 40 三档 `[未核实]`——抓不到可文本化的数值页，见 §9。

### 4.2 osw 的 h-* 各对应什么密级

| osw 类 | 高度 | 处数 | 对应成品档 | 判定 |
| --- | --- | --- | --- | --- |
| `h-6` | 24px | （按钮 `xs`） | Primer `xsmall` = 24 | ✅ 最紧凑档 |
| `h-7` | 28px | 13 | Primer `small` = 28 | ✅ 紧凑档 |
| `h-8` | 32px | **51** | Primer `medium` = Fluent 中 / Carbon `size-sm` = **32** | ✅ **标准档（默认）** |
| `h-9` | 36px | 15 | **无任何一家有 36px**（Carbon 是 32→40） | ⚠️ **半档，需归并** |
| `h-10` | 40px | 5 | Primer `large` / Carbon `size-md` = 40 | ✅ 宽松档 |
| `h-11` | 44px | 8 | **不是控件高度**，是 Primer `minTarget.coarse`（触控最小可点） | ⚠️ 语义被误用 |
| `h-12` | 48px | 1 | Primer `xlarge` / Carbon `size-lg` = 48 | 大档（仅 1 处，可归 40） |

### 4.3 桌面产品该收敛成几档

osw 是**桌面单窗口应用**，指针是鼠标（Primer 的 fine pointer 分支），所以：

**建议 3 档 + 1 个触控下限：**

| 档 | 高度 | 用途 | 依据 |
| --- | --- | --- | --- |
| 紧凑 | **28px** | 工具条、表格行内操作、菜单项（`h-7`） | Primer `small` |
| 标准 | **32px** | 表单控件与默认按钮（`h-8`，与 `Input` / `Select` 对齐） | Primer `medium` = Fluent 中 = Carbon `size-sm` |
| 宽松 | **40px** | 页面级主操作、空状态 CTA（`h-10`） | Primer `large` = Carbon `size-md` |
| （触控下限） | **44px** | **只在粗指针媒体查询下作为最小可点区域**，不作控件高度 | Primer `minTarget.coarse` |

**归并动作**（本文只给结论）：
- `h-9`(36px, 15 处) → 归 **32px**（并入标准档，表单行以 32 为主）或 40px；36 不在任何成熟系统的格子上。
- `h-11`(44px, 8 处) → 复核是否为「误当控件高度」；若是触控目标用途，应写成 `min-h-11` 并限定在粗指针分支。
- `h-12`(48px, 1 处) → 归 40px。
- 24px 档保留，只给图标按钮（`icon-xs`）与表格行内极小操作。

---

## 5. 层级 elevation：Fluent elevation / Carbon layering → osw

### 5.1 上游的层级模型

**Fluent 2**（`[源码]`，`lib/utils/shadows.js`）——**阴影档位名就是「层级深度」**，把 shadow 与 z 层绑在一起：

| depth | 阴影（原文结构） |
| --- | --- |
| `shadow2` | `0 0 2px ambient, 0 1px 2px key` |
| `shadow4` | `0 0 2px ambient, 0 2px 4px key` |
| `shadow8` | `0 0 2px ambient, 0 4px 8px key` |
| `shadow16` | `0 0 2px ambient, 0 8px 16px key` |
| `shadow28` | `0 0 8px ambient, 0 14px 28px key` |
| `shadow64` | `0 0 8px ambient, 0 32px 64px key` |

`[文档]` Fluent 官方原文（`ElevationDepth.md`）：
> Depth (also referred to as elevation) is used to draw focus to an experience and add a physical materiality to the app.
> Shallow levels are reserved for items that are closely connected to the canvas or view, such as tiles.
> Deeper levels create a prominent frame around the surface, drawing strong focus to self-contained experiences like dialogs.

**Primer**（`[源码]`，`src/tokens/functional/shadow/shadow.json5`）：把阴影按**用途**分两组，
`resting.{xsmall,small,medium}`（静止表面）与 `floating.{small,medium,large,xlarge}`（浮层），
并在 `z-index.json5` 里把 z 与语义绑定：`sticky` 100 / `dropdown` 200 / `overlay` 300 / `modal` 400 / `popover` 500 / `skipLink` 600。

**Carbon**（`[文档]` 概念）：用 `layer-01/02/03` 与 `field-01/02/03` 的**明度台阶**分层，不靠阴影。

### 5.2 osw 浮层实况（实测）

| 浮层 | 现状实现 |
| --- | --- |
| Popover / DropdownMenu / ContextMenu / Select / Combobox | `shadow-none` + `border-[0.5px] border-components-panel-border` + `bg-components-panel-bg-blur` + `backdrop-blur-panel` |
| Tooltip | 反色实底 `bg-foreground` / `text-background`，无额外阴影 |
| Dialog / AlertDialog | 内容 `bg-popover`，无阴影；遮罩 `bg-black/10` + `backdrop-blur-xs` |
| Sheet / Drawer / Toast | 无额外阴影 |

实测 `shadow-*` 只剩三类：`shadow-none` 18 处、`shadow-card` 11 处，以及模型测试浮窗使用的 `shadow-card-hover`。
历史 shadcn 残留的 `shadow-md/lg/xs/sm/xl` 只存在于注释，不再存在于生产类名。

### 5.3 结论：明度台阶 + 轻阴影 + 语义 z 层

最终实现没有走“完全无阴影”的旧建议，而是按用途拆开：

1. **页面分层**使用 `inset → canvas → card` 的明度台阶，卡片再加 `shadow-card` 补足分离感，
   与 Carbon 用 layer 区分表面的方向一致。
2. **非模态浮窗**（模型测试面板等）使用 `shadow-card-hover`；它不抢模态层的注意力。
3. **弹出层**继续用 0.5px 边框 + 半透明毛玻璃底 + `backdrop-blur-panel`，不叠加阴影，
   在暗色下也不会变成大块投影。
4. **全局堆叠层级**已用 6 个 `--z-index-*` token 固化：
   `content 10 / sticky 20 / page-header 25 / sidebar 30 / floating 40 / portal 50`（见 §7.3）。

局部数值 z 仍允许存在于工作流节点、打印机插图和日历等自身隔离的堆叠上下文中。
`--shadow-card` / `--shadow-card-hover` 的值放在 `:root` 与 `.dark` 的运行时变量里，
再经 `@theme inline` 暴露给 Tailwind，确保明暗切换真正生效。

---

## 6. 状态矩阵完备性：Primer button 状态网格 → osw 缺口

### 6.1 Primer 的网格（`[源码]`，`src/tokens/component/button.json5`）

Primer 把按钮状态写成**死网格**：

- **变体 6 个**：`default` / `primary` / `invisible` / `outline` / `danger` / `inactive`
- **状态 5 个**：`rest` / `hover` / `active` / `selected` / `disabled`
- **通道 4~5 个**：`fgColor` / `iconColor` / `bgColor` / `borderColor`（+ `shadow`，含 `resting` / `selected`）

即 **每个变体约 18~20 个格子**。焦点态不在组件 token 里，而是全局 `focus.json5`：
`outline: 2px solid {borderColor.accent.emphasis}`、`width: 2px`、`offset: -2px`（`[源码]`）。

### 6.2 osw 现状

| 变体 | rest | hover | active | focus-visible | disabled | loading | selected |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `primary`（`default`） | ✅ bg/text/border | ✅ bg-hover | ✅ bg-active | ✅ `state-accent-solid` + 2px 环 / 2px offset | ✅ 共享 disabled bg/text/border | ❌ | ❌ |
| `secondary`（`outline`） | ✅ bg/text/border | ✅ bg-hover + border-hover | ✅ bg-active | ✅ 同上 | ✅ 共享 disabled bg/text/border | ❌ | ❌ |
| `tertiary`（`secondary`） | ✅ bg/text | ✅ bg-hover | ✅ bg-active | ✅ 同上 | ✅ 共享 disabled bg/text/border | ❌ | ❌ |
| `ghost` | ✅ text | ✅ bg-hover | ✅ bg-active | ✅ 同上 | ✅ 共享 disabled bg/text/border | ❌ | ❌ |
| `destructive` | ✅ `destructive-ghost-{bg,text}` | ✅ `destructive-ghost-bg-hover` | ✅ `destructive-ghost-bg-active` | ✅ `state-destructive-solid` + 2px 环 / 2px offset | ✅ 共享 disabled bg/text/border | ❌ | ❌ |

（`✅` 有显式 token 或已落地的共享语义契约；`❌` 仍缺失。`link` 变体继续使用 `text-primary`，不在这张 5 变体网格里。）

### 6.3 补齐与剩余清单

**本轮已补齐**：

| 组 | 落地 | 结果 |
| --- | --- | --- |
| `active` | 5 个 `components-button-*-bg-active` | 按下态改由颜色反馈表达，移除 `translate-y-px` 位移 |
| `disabled` | 共享 `components-button-disabled-{bg,text,border}` | 五个变体不再用 `opacity-50` 压暗，明暗可分别校准 |
| `focus-visible` | 2px 环 + 2px offset；常规用 `state-accent-solid`，危险态用 `state-destructive-solid` | Button 内部宽度、位置和语义色统一，不再使用 `/20` alpha 环 |

**仍缺**：

| # | 缺的格子 | 涉及变体 | 现状 | 问题 |
| --- | --- | --- | --- | --- |
| 1 | `loading` | 全 5 个 | 无（`Spinner` 组件存在但 Button 无 loading 契约） | 提交类操作只能由调用方拼装，缺 `aria-busy` 与宽度保持 |
| 2 | `selected` / `aria-pressed` | 全 5 个 | 无（`aria-expanded` 借用 bg-hover） | 切换类按钮没有选中态 token |
| 3 | `icon-color`（独立于 text） | 全 5 个 | 图标继承 `text` | Primer 把 icon 与 text 分开；单独的图标强调仍无法表达 |

---

## 7. 本轮已落地的 token 清单

下面列出本轮已经进入源码的 token；仍待组件层决策的状态族另见 §7.4。

### 7.1 字号（1 个，已落地）

| token | 值 | 层 | 为什么现有档位不够 |
| --- | --- | --- | --- |
| `--text-compact` | `0.8125rem`(13px) / 行高 16px | 品牌层（密度手感） | Tailwind 的 `xs`(12) 偏低、`sm`(14) 偏高，**13px 这一格三家成熟系统都没有**（Carbon 12→14 直跳）；它承担紧凑控件文本，行高落在已有 16px 基线上 |

### 7.2 层级与阴影（已落地）

| token | 值 | 层 | 为什么现有档位不够 |
| --- | --- | --- | --- |
| `--blur-panel` | `5px` | 品牌层 | 浮层毛玻璃的唯一强度；原先 11 处写成 `backdrop-blur-[5px]`，改一次要动 11 个文件 |
| `--shadow-card` | 亮/暗两套运行值 | 品牌层 | 卡片需要比明度台阶再多一点分离感；值必须经运行时变量引用，才能让 `.dark` 覆盖生效 |
| `--shadow-card-hover` | 亮/暗两套运行值 | 品牌层 | 模型测试等非模态浮窗需要加强一档，但不与 portal 浮层争夺层级 |

### 7.3 z 层（6 个，语义命名，已落地）

借鉴 Primer 把 z 与语义绑定的做法，但按本应用只有单窗口和 portal 的结构收成 6 档：

| token | 值 | Tailwind 类 | 谁在用 |
| --- | ---: | --- | --- |
| `--z-index-content` | 10 | `z-content` | `AppLayout` 内容容器 |
| `--z-index-sticky` | 20 | `z-sticky` | 粘性表头 |
| `--z-index-page-header` | 25 | `z-page-header` | `PageHeader`，保证表头不会盖住页头动作按钮 |
| `--z-index-sidebar` | 30 | `z-sidebar` | 应用侧栏 |
| `--z-index-floating` | 40 | `z-floating` | 模型测试浮窗、工作流底部 dock |
| `--z-index-portal` | 50 | `z-portal` | Dialog / Sheet / Drawer / Popover / Dropdown / Select / Combobox / Tooltip / Toast |

工作流节点、打印机插图和日历等组件内部仍保留局部数值 z，它们是隔离堆叠上下文，不属于全局层级。

### 7.4 按钮状态（三组已落地）

| token 组 | 通道 | 落地结果 |
| --- | --- | --- |
| `--color-components-button-{primary,secondary,tertiary,ghost,destructive-ghost}-bg-active` | bg | 5 个按下态档位已接入；`primary` 版本由 `--primary` 派生，其余有 `.dark` 覆盖 |
| `--color-components-button-disabled-{bg,text,border}` | bg / text / border | 5 个变体共享一套禁用三通道；Button 不再使用 `disabled:opacity-50` |
| `button.tsx` 的 `focus-visible` 契约 | ring | 统一 2px 环 + 2px offset；常规用 `state-accent-solid`，危险态用 `state-destructive-solid`，未另建 `components-button-focus-ring` token |

连同 `destructive-ghost-bg`，按钮 token 从 17 个增至 **26 个**；C 层颜色总计 118 个，
`.dark` 显式覆盖 94 个，未覆盖 24 个。

### 7.5 明确**不**新增（本轮边界）

| 项 | 理由 |
| --- | --- |
| 通用 `--spacing-*` | Tailwind 动态刻度已是 Carbon 13 档的超集；只给页面壳另设 10 个 `--layout-*` 语义变量 |
| 浮层大阴影 | 弹出层继续靠细边 + 毛玻璃分层；只给卡片和非模态浮窗两档轻阴影 |
| 新圆角刻度 | 圆角已由单一 `--radius` 派生；任意值里的 3/5/7px 应**归位**到 sm/md/lg，而不是补偿刻度 |
| 新的颜色体系 | 品牌层色值只允许存在于 `@theme`，且必须语义命名——不因这份映射新增任何视觉命名色 |

---

## 8. 证据来源

| 来源 | 版本 / 路径 | 用于 |
| --- | --- | --- |
| `@carbon/layout` | `11.62.0` → `js/generated/layout-tokens.js`、`scss/generated/_spacing.scss` | `spacing-01..13` 全部数值、`size-*`、`borderRadius*` |
| `@carbon/type` | `11.70.0` → `scss/_scale.scss`、`scss/_styles.scss` | `$type-scale` 公式与命名档 |
| `carbon`（仓库） | `packages/themes/src/tokens/layout.ts`（`main`） | `spacing-01..13` 的 token 名清单 |
| `@fluentui/tokens` | `1.0.0-alpha.24` → `lib/global/{fonts,spacings,durations,borderRadius}.js`、`lib/utils/shadows.js`、`lib/global/typographyStyles.js` | Fluent 字号/行高/间距/阴影 depth/时长/圆角 |
| `fluentui`（仓库） | `apps/public-docsite/src/pages/Styles/ElevationPage/docs/web/ElevationDepth.md`（`master`） | elevation 与「深度」的官方定义 |
| `@primer/primitives` | `11.10.0` → `src/tokens/{base/size/size.json5, base/typography/typography.json5, functional/size/size.json5, functional/size/z-index.json5, functional/size/radius.json5, functional/shadow/shadow.json5, component/button.json5, component/focus.json5}` | 控件高度、字号、z 层、圆角、阴影、按钮状态网格、焦点环 |
| `tailwindcss`（仓库） | `packages/tailwindcss/theme.css`（`main`） | `--spacing: 0.25rem`、`--text-*`、`--radius-*`、`--shadow-*` 默认值 |
| `osw`（本仓） | `packages/console/source/styles/tokens/**`、`packages/console/source/**` | §1 全部计数与 §5.2 浮层实况 |

计数命令（可复现）：

```bash
node scripts/design-system/extract-tokens.mjs --check
cd packages/console/source
rg -o --no-filename '\[[0-9.]+px\]' --glob '*.{ts,tsx}' . | sort | uniq -c | sort -rn
rg -o --no-filename 'text-(2xs|compact|xs|sm|base|lg|xl|2xl)\b' --glob '*.{ts,tsx}' . | sort | uniq -c | sort -rn
rg -o --no-filename 'shadow-(none|card|card-hover)\b' --glob '*.{ts,tsx}' . | sort | uniq -c | sort -rn
```

---

## 9. 未核实项

| 项 | 状态 | 为什么 |
| --- | --- | --- |
| **Fluent 2 的控件高度（24 / 32 / 40）** | `[未核实]` | `@fluentui/tokens` 里没有控件高度 token（已逐个包内检索 `controlHeight` / `Height`，无命中）；Fluent v9 按钮高度由 `spacing + lineHeight` 合成；官网数值页是 JS 渲染，抓不到可文本化的原文。**§4 的成品档只引用了 Primer（有 token）与 Carbon（有 size 刻度）** |
| **Carbon 的 `short / medium / tall` 密度三档** | `[未核实]` | `carbon@main` 的 `packages/styles/scss` 与 `packages/carbon-components/scss` 里都**没有** `density` 相关文件；该三档是 v10 的旧概念，现行 v11 用组件 `size` prop 代替。§4 未把它当依据 |
| **Carbon layering 的官方页原文** | `[未核实]` | `carbon-website` 仓库与 sitemap 里找不到固定的 density / layering 文档路径（站点已迁到 CMS）。§5.1 只写「明度台阶分层」这一概念，未引用具体 URL |
| **Primer `floating.{small,medium,large,xlarge}` 的精确数值** | 部分核实 | 档位名、用途与 `floating.small` 的三层结构（`0 0 0 1px α0.25` / `0 6 12 -3 α0.04` / `0 6 18 0 α0.12`）已核实；`medium/large/xlarge` 只核实了档位与用途，未逐值抄录（JSON5 的嵌套结构未做全量解析） |
| **趋势图 5 色的色盲可辨性** | `[未核实]` | 5 条系列已全部接入 `chart-1..5`，但色板没有做 deuteranopia / protanopia 模拟 |

---

## 附：给评审用的速查

| 问题 | 结论 |
| --- | --- |
| 间距要新增通用 `--spacing-*` 吗 | **不要**。Carbon 13 档全在 Tailwind 动态刻度内，缺档 0；页面壳另用 10 个 `--layout-*` |
| 原 78 处任意像素现在怎样 | 普通界面的任意字号、任意模糊与任意间距已清零；只剩 3 处圆角和发丝线 / 容器断点等登记例外 |
| 字号缺哪一档 | **只缺 13px** → 已新增 `--text-compact`（13 / 16，品牌层） |
| 桌面密度收敛成几档 | **3 档**（28 / 32 / 40）+ 44px 触控下限；`h-9`(36) 是半档，需归并 |
| 阴影与 z 层怎样定 | 卡片 `shadow-card`、非模态浮窗 `shadow-card-hover`；弹出层不叠阴影；全局 z 已用 5 个语义 token |
| 状态矩阵缺几格 | `active`、`disabled`、Button 焦点已落地；还剩 `loading`、`selected`、独立 `icon-color` |
