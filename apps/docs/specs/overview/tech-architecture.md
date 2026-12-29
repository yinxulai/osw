# 技术架构与框架选型

> **状态说明：本文描述 v0.3 当前实现与明确的后续边界。** 数据库、关系模型、核心路由、请求观测、管理 API、协议适配器和渲染层分域已经落地；请求链路字段严格区分 `client*`、`upstream*` 与配置实体的 `provider*`。管理服务与控制台已迁移到 `@taicode/common-server` / `@taicode/common-web` 的 `defineServer` / `defineWeb` 组合根，OpenAPI 由同一份路由声明生成。重构细节见 [define-server-web-refactor.md](./define-server-web-refactor.md)；发布包端到端验证以 [`../roadmap.md`](../roadmap.md) 的剩余发布验收项为准。

## 整体技术栈

| 层级 | 技术选型 | 说明 |
|------|----------|------|
| 桌面壳 | Electron | 跨平台桌面应用 |
| 构建工具 | Vite + Turborepo | 三份 Vite 配置分目标构建；turbo 统一任务编排与依赖顺序 |
| 主进程 | TypeScript + 原生 Node `http`（代理）+ Fastify（管理，经 `@taicode/common-server`） | 代理与管理是独立监听器；管理服务用 common 的 `defineServer` 装配 |
| 代理透传 | 原生 `http.request` + 手动 pipe | 流式可控、依赖最少 |
| Schema 定义 | Zod | 运行时类型校验、配置声明、API 请求/响应验证 |
| API 规范 | Zod Schema + `defineRouter` | 管理契约由 `packages/core/source/server/routes/*` 的 `defineRouter` 声明，`generateOpenApi` 直接投影成 OpenAPI |
| 代码生成 | 未使用 | 控制台 API client 为 `packages/console/source/api/client.ts` 中的手写轻量 fetch 封装，由 `web/clients/management.ts` 的 `defineClient` 接入组合根 |
| 本地存储 | SQLite（`node:sqlite` + Drizzle ORM）+ 系统密钥环 | 配置和日志存 SQLite，密钥存 keychain |
| 数据库迁移 | 单一首发基线 + 发布后版本迁移 | 首发结构干净，发布后升级可追踪 |
| 渲染进程 | React 19 + TypeScript | 控制台 UI，`defineWeb` 装配 |
| UI 组件 | shadcn/ui + Tailwind CSS | 现代、可定制、体积小 |
| 状态管理 | 轻量外部 Store + React hooks | 共享应用状态、缓存和轮询 |

## 关键技术决策

### 为什么管理服务用 common 的 defineServer

代理透传仍然使用原生 `http.request` + 手动 pipe：它需要完全掌控流式请求/响应，
框架只会增加抽象成本。代理服务是纯 Node 模块，Electron 只是宿主，未来可抽
CLI / 无头模式（规划见 [packaging.md](../platform/packaging.md)）。

管理服务不再自研分发，而是用 `@taicode/common-server`：

- **一份定义三处消费**：`startServer` / `createTestServer` / `generateOpenApi`
  读同一个 `defineServer` 产物，测试、运行、文档不可能分叉。
- **单元有明确依赖方向**：store / config / client / service / plugin / route
  的可用视图由 `uses` 推导，拿不到的东西在类型上不存在。
- **鉴权与错误只有一套**：管理口令网关、CORS、预检、开发路径门、响应信封
  与错误映射由框架和插件统一执行，路由本身只描述业务。
- **OpenAPI 免费获得**：路由声明里的 method / path / operationId / schema
  直接投影成文档，不维护第二份契约。

两个监听器仍共享应用级数据库和密钥存储，但生命周期独立；停止或重启代理不会
中断管理 API。
### 为什么用 Zod 做 Schema

- **单一真相源**：配置模型、API 请求/响应、数据库行都用 Zod schema 定义，TypeScript 类型从中推导
- **运行时校验**：管理 API 的入参出参、供应商包导入导出、数据库读写都在边界处校验，保证数据一致性
- **边界明确**：当前使用 Zod 做运行时校验和共享契约；未来若接入 OpenAPI，必须以现有 Schema/路由为基础，不能反向虚构已生成的类型或接口文件
- **零依赖膨胀**：Zod 体积小，不引入额外运行时

### 为什么管理 API 仍以 POST 动作路径为主

历史与使用习惯决定了绝大多数管理 API 仍是 `POST /api/资源/动作`（当前 110 条中
109 条是 POST，唯一 GET 是 `/api/telemetry/preview`）。迁移到 `defineRouter`
后**路径不变**，但路由声明必须显式写出 `method`、`path`、`operationId`、
`access` 与 `response`，可读性和可文档性都比旧的隐式注册表强。

- **结构化错误**：统一信封 `{ status, message, data }`，`status` 是稳定错误码，
  前端按它本地化。
- **HTTP 状态码有语义**：带合法 `statusCode` 的 `AppError` / `UserError` /
  `SystemError` 原样保留；缺省时 `UserError → 400`、`SystemError → 500`；
  Zod 校验失败固定为 400 `VALIDATION_ERROR`，未知错误为 500。
- **控制动作明确**：启动、停止、重启代理等管理操作直接表达为
  `/api/proxy/动作`。

### OpenAPI

OpenAPI 由 `generateOpenApi(server)` 从路由声明直接投影，不需要单独的
`openapi-typescript` 生成链。`GET /system/openapi` 由 common 内置路由提供。
### 为什么用 SQLite 替代 JSON/JSONL

- **查询能力**：日志筛选、分页、统计用 SQL 比遍历 JSONL 高效得多
- **事务一致性**：配置变更（如删除 Provider 级联禁用 Provider 模型）用事务保证原子性
- **迁移可控**：首发前只保留最终基线，首发后冻结基线并追加事务化版本迁移
- **单文件部署**：SQLite 是单个文件，和 JSON 一样便携，备份/供应商包导入导出都方便
- **Drizzle ORM**：提供类型安全的同步数据访问，SQLite 查询集中在 database store 边界；基于 Node 22.5+ 内置 `node:sqlite`，零原生依赖、无 ABI 问题

## 项目结构

```
osw/
├── package.json                         # 工作区根：脚本入口 + 全部运行期依赖
├── pnpm-workspace.yaml
├── turbo.json                           # 任务编排与依赖顺序（build / typecheck / lint / test / dev）
├── tsconfig.json / tsconfig.base.json   # 共享编译选项：各包 extends 前者，后者供构建期使用
├── eslint.config.js                     # 分层守卫与包边界守卫经 packages/toolkit 挂在 pnpm lint 上（vitest 与 tsc 的配置住在 packages/toolkit）
├── docs/                                # 文档：上游协议参考 + 产品规格
│   ├── references/                      # 三家上游 API 的逐字快照
│   └── product/                         # 产品规格文档
├── packages/                            # 工作区内部包：可被第三方消费的库 + 开发工具
│   ├── contracts/                       # 共享契约：Zod schema、协议表、i18n 目录、宿主接口
│   │   └── source/
│   │       ├── schemas.ts
│   │       ├── protocols.ts
│   │       ├── keychain.ts
│   │       ├── runtime-profile.ts
│   │       ├── i18n/                    # i18n 核心与语言目录，见 ../data/i18n.md
│   │       └── router/                  # 路由契约类型、预设与规则表引擎
│   │
│   ├── core/                            # 核心主体：runtime + management + proxy + database
│   │   ├── drizzle/                     # 迁移基线（随包分发，打包时映射进 asar）
│   │   ├── drizzle.config.ts
│   │   ├── scripts/                     # db.mjs、check-proxy-layers.mjs
│   │   └── source/
│   │       ├── index.ts                 # 外部生命周期入口
│   │       ├── runtime/server-runtime.ts # ServerRuntime 启动/停止编排
│   │       ├── server/                  # 管理服务 defineServer 组合根、插件与 defineRouter 路由
│   │       ├── management/              # 配置管理领域实现：任务、诊断、云同步、传输、静态托管实现
│   │       ├── proxy/                   # 分层代理链路，见 ../proxy/proxy-engine.md
│   │       ├── database/                # SQLite + Drizzle 持久化层及按领域拆分的 *-store.ts
│   │       ├── infrastructure/secrets/  # 系统密钥环适配
│   │       └── security/                # Host validation
│   │
│   ├── console/                         # React 控制台，构建为静态产物
│   │   ├── index.html
│   │   ├── vite.config.ts               # 渲染层构建（固定端口 5173，strictPort）
│   │   ├── components.json / public/    # shadcn 配置与静态资源
│   │   ├── scripts/                     # i18n 硬编码门禁插件、vitest setup
│   │   └── source/
│   │       ├── web/                     # defineWeb 组合根、defineRoute、defineWebShell、search、客户端与 service
│   │       ├── api/                     # client.ts + 按领域 API modules
│   │       ├── data/                    # react-query 取数与写入绑定
│   │       ├── store/                   # persisted store、页面 scratch、app-ui
│   │       ├── components/              # shadcn/ui 组件 + 业务组件
│   │       ├── pages/                   # 按页面目录组织的 page、service、hooks
│   │       ├── routing/                 # 路径表、面包屑与地址栏覆盖读取
│   │       └── shell/                    # 两个入口共享的 QueryClient / I18n / 错误边界
│   │
│   └── toolkit/                         # 跨包开发脚本：任务编排、版本写入与校验、包边界守卫、脚本运行库
│       ├── tsconfig.check.json          # 覆盖全部包的一份类型检查程序（由 scripts/typecheck.mjs 调用）
│       ├── vitest.config.ts             # 单一测试配置，按包过滤（由 scripts/test.mjs 调用）
│       └── scripts/                     # lint / test / typecheck / version / 包边界守卫 / lib
│
├── apps/                                # 宿主壳，不作为库发布
│   ├── app/                             # Electron 主进程、预加载与服务进程
│   │   ├── vite.config.ts               # 主进程构建（ESM）
│   │   ├── vite.preload.config.ts       # preload 构建（CJS，必须与主进程分成两次构建）
│   │   ├── vite.server.config.ts        # 服务进程构建（ESM，utilityProcess 入口）
│   │   ├── vite.shared.ts               # 三个入口共用的别名、Node 外部化与 target
│   │   ├── electron-builder.config.cjs  # 打包配置
│   │   ├── build/                       # 应用图标与托盘图标
│   │   ├── scripts/                     # build.mjs、dev.mjs、release-notes.mjs、macos-adhoc-sign.cjs
│   │   ├── output/command/              # 构建产物：index.js（主进程）+ preload.js + service-main.mjs（服务进程）
│   │   └── source/
│   │       ├── index.ts                 # Electron 应用编排
│   │       ├── preload.ts               # 暴露最小化 API 给渲染进程
│   │       ├── server-host.ts           # 服务进程的宿主侧遥控器（fork/重启/停机/设置广播）
│   │       ├── service.ts               # 服务进程的构建入口（转出 core 的 service-main）
│   │       ├── auto-launch.ts           # 开机自启
│   │       ├── tray-manager.ts          # 菜单栏/托盘管理
│   │       ├── updater.ts               # 自动更新
│   │       ├── i18n.ts                  # 原生界面语言
│   │       └── secret-store.ts          # 系统密钥环封装
│   │
│   └── cli/                             # 命令行宿主（`osw`）
│       ├── vite.config.ts               # ESM 构建（自带外部化 / platform / define）
│       ├── scripts/                     # build.mjs、smoke.mjs
│       ├── output/                      # 构建产物：index.js + web/（控制台）+ 按需分块
│       └── source/                      # index.ts（分发与退出码）、options.ts、宿主适配与 commands/
│
└── release/                             # 打包产物
```

包边界、每包构建产物、目录归属与阶段划分见 [packaging.md](../platform/packaging.md)。目录名统一用 `source/`；根目录只留工作区级配置；脚本按业务归入各包 `scripts/`（跨包的收在 `packages/toolkit/scripts/`）；turbo 接管任务编排；三份 Vite 配置各自构建一个目标（控制台 / 主进程 / preload）；导入别名沿用旧名（`@common` / `@server` / `@`）但重指向新位置。

## 模块地图

模块职责只在这里定位，细节各有权威文档，不再逐文件重述：

| 模块 | 职责 | 权威文档 |
| --- | --- | --- |
| `packages/core/source/runtime` | 进程级组装与生命周期：启动/停止 management 与 proxy，失败回滚 | [server-architecture.md](./server-architecture.md) |
| `packages/core/source/server` | 管理服务 `defineServer` 组合根、store / config / client / service / plugin 与 `defineRouter` 路由 | [server-architecture.md](./server-architecture.md) |
| `packages/core/source/management` | 配置管理领域实现：Provider 传输、云同步、任务、诊断、实时流与静态托管实现 | [server-architecture.md](./server-architecture.md) |
| `packages/core/source/management/diagnostics` | 渠道诊断的领域模块：请求构造、流式读取、轮次汇总、目标规划（都不认识 HTTP） | [diagnostics.md](../operations/diagnostics.md) |
| `packages/core/source/management/tasks` | 进程级通用任务队列：生命周期引擎、kind 注册（渠道诊断是第一个）、推送通道 | [task-queue.md](./task-queue.md) |
| `packages/core/source/proxy` | 代理请求链路：入口、路由、规划、执行、协议、修饰、观测 | [proxy-engine.md](../proxy/proxy-engine.md) |
| `packages/core/source/database` | SQLite + Drizzle 持久化层与按域拆分的 `*-store.ts` | [data-model.md](../data/data-model.md) |
| `packages/core/source/infrastructure`、`packages/core/source/security` | 密钥环适配 | [security-privacy.md](../operations/security-privacy.md) |
| `packages/contracts/source` | 全形态共享契约（Zod schema、协议表、路由类型、i18n 核心与语言目录） | 各自主题文档、[i18n.md](../data/i18n.md) |
| `apps/app/source` | Electron 主进程：窗口、托盘、开机自启、自动更新、密钥存储 | [desktop.md](../platform/desktop.md) |
| `packages/console/source` | React 控制台：五层分层（组装 / 视图 / 绑定 / 领域 / 传输），业务逻辑不依赖 React | [console-architecture.md](./console-architecture.md) |

代理服务与管理服务是两个独立监听器：代理可单独停止、重启而不影响管理服务，两者都由 `ServerRuntime` 持有。协议范围以 `packages/contracts/source/protocols.ts` 为准，当前包含 OpenAI Completions / Responses、Anthropic Messages 与 Google Gemini 四种协议；Gemini 仅支持原生透传，不参与协议转换；Custom 协议暂不支持。

### 管理 API 契约

管理 API 挂在独立管理服务的 `/api` 前缀（默认 `127.0.0.1:9301`），React UI 与未来的 CLI 复用同一套接口。

设计原则：

- 路径与动作保持不变；绝大多数是 `POST /api/资源/动作`
- 统一信封 `{ status, message, data }`；`status === "SUCCESS"` 表示成功
- 错误码放在 `status`；HTTP 状态码保留 `AppError` 的合法 `statusCode`，
  无合法值时 `UserError → 400`、`SystemError → 500`，schema 校验为 400 `VALIDATION_ERROR`

```ts
// 成功
{ status: "SUCCESS", message: "ok", data: { ... } }

// 失败
{ status: "RESOURCE_NOT_FOUND", message: "Provider not found", data: null }
```

接口清单不在文档里维护，按域查阅 `packages/core/source/server/routes/`（每条路由就是一个 `defineRouter`）：

| 域 | 源码位置 |
| --- | --- |
| Provider / ProviderModel / 端点 / 调度关系 | `server/routes/catalog/` |
| ProviderModel 绑定关系、请求重写规则 | `server/routes/relations/` |
| 设置、代理生命周期、开发种子 | `server/routes/operations/` |
| 运行日志、请求日志、统计分析 | `server/routes/observability/` |
| 路由工作台（策略图与试跑） | `server/routes/router/` |
| 模型测试、协议发现、出站代理测试 | `server/routes/diagnostics/` |
| 供应商包导入导出 | `management/provider-transfer/` |

所有路由作为 `defineServer({ routes })` 的数组元素声明，不提供兼容别名。

### 数据存储

SQLite（`node:sqlite` + Drizzle ORM）承载配置与日志，表结构与字段定义见 [data-model.md](../data/data-model.md)。**两个数据库文件互不相干**：

| 文件 | 角色 | Drizzle 定义 | 迁移链 |
| --- | --- | --- | --- |
| `config-<n>.db` | 用户配置（12 张表） | `packages/core/source/database/config-schema.ts` | `packages/core/drizzle/config/` |
| `data-<n>.db` | 系统观测数据（10 张表） | `packages/core/source/database/data-schema.ts` | `packages/core/drizzle/data/` |

拆分的理由与两条边界见 [data-model.md](../data/data-model.md) §2.1；文件名里的版本号是两个**独立的 schema 版本**常量，不住在应用版本号上。

- 首发基线：两条链各自只保留一份由 schema 直接生成的首发基线迁移与快照，`pnpm db:generate` 按角色各生成一次（drizzle-kit 一份配置只能喂一条链，所以是两份 `drizzle.config.<role>.ts`）
- 基线随 `@one-switch/core` 包分发：开发期从模块目录逐级上溯找到 `packages/core/drizzle`，再按角色下钻一层；打包后则命中与入口同层的那份映射（`app.asar/output/command/` 上溯两层就是 asar 根），不存在第二套深度
- 链上只有那条基线，不保留增量迁移：改结构 = 改 schema + 就地把基线重新生成一遍，目录名沿用原来那一个（运行时迁移器按目录名判定是否已应用，改名会被当成新迁移重放）
- 换代（把 `DATABASE_SCHEMA_VERSIONS` 加一并换文件名）只发生在应用大版本发布时，用来甩掉磁盘上的旧文件；它与「本次改了多少结构」无关，日常结构变化不换文件名
- 库边界由 `packages/core/scripts/check-database-boundaries.mjs` 在 `pnpm lint` 中强制：每个 store 只碰自己那个库，两份 schema 不互相引用
- API Key 等敏感信息存在系统密钥环中，数据库只存引用 ID

### 运行环境与 profile

开发版与正式版通过 `packages/contracts/source/runtime-profile.ts` 的显式 profile 区分，profile 统一定义应用数据目录、代理端口、管理端口与管理 API 地址，各宿主（Electron 主进程、服务端、控制台）共用同一配置源。

| profile | 数据目录 | 代理端口 / 管理端口 |
| --- | --- | --- |
| 开发 | `~/.osw-development` | 19300 / 19301 |
| 正式 | `~/.osw` | 9300 / 9301 |

数据库文件、密钥文件与监听端口三者完整隔离。命令行形态也走同一份 profile：数据目录名一律取自 `dataDirectoryName`，命令行恒定跑正式档（见 [packaging.md](../platform/packaging.md) §5.5）。

### 渲染进程

React 19 + TypeScript + shadcn/ui + Tailwind。**业务逻辑不认识 React，React 只是渲染层**：`api/` 是传输层，`data/` 是取数与写入的绑定层，`lib/`、`catalog/`、`platform/`、`pages/*/lib/` 是纯领域层，`components/` 只负责画。应用由 `defineWeb` 装配（`web/app.ts`），路由用 `defineRoute` 声明，入口用 `mountWebApp`。分层的完整说明、依赖方向与护栏见 [console-architecture.md](./console-architecture.md)。

侧边栏分组与页面清单以 `packages/console/source/components/app-sidebar.tsx` 为准，各页面职责见 [desktop.md](../platform/desktop.md) 的控制台页面表。

## 构建与打包

包拆分后的交付形态与每包构建产物见 [packaging.md](../platform/packaging.md)「交付形态」「构建与测试编排」。渲染进程与宿主是两套独立构建：控制台由 `packages/console/vite.config.ts` 构建为静态产物，Electron 主进程、preload 与服务进程由 `apps/app/` 下的三份配置分别构建；宿主不再内联渲染层构建。

### Vite

- 控制台：`packages/console/vite.config.ts`，输出 `packages/console/output/`，dev server 固定 `127.0.0.1:5173`
- 主进程（ESM）：`apps/app/vite.config.ts`，输出 `apps/app/output/command/index.js`
- preload（CJS）：`apps/app/vite.preload.config.ts`，输出 `apps/app/output/command/preload.js`；必须与主进程分成两次构建，因为 Vite 一份配置只能产出一个格式
- 服务进程（ESM）：`apps/app/vite.server.config.ts`，输出 `apps/app/output/command/service-main.mjs`（外加按 hash 命名的共享 chunk）；它必须是**独立的一次构建**，因为主进程与服务进程的外部化边界不同：`node:sqlite` 允许进服务进程的 chunk 图，却**不得**被拉进主进程
- 三份配置共用 `apps/app/vite.shared.ts` 里的别名、Node 内置模块外部化与 `target: node22`
- 开发时默认 `pnpm dev` 只起**桌面应用这一条链路**（`turbo run dev --filter=@one-switch/app --filter=@one-switch/console`）：控制台 dev server 与宿主进程，官网 `@one-switch/www`、文档站 `@one-switch/docs` 不参与；要看全部四份用 `pnpm dev:all`，单独看某个站点用 `pnpm dev:www` / `pnpm dev:docs`。宿主侧的实际编排在 `apps/app/scripts/dev.mjs`：先等控制台 dev server 起来，再起五份 `vite build --watch`（主进程、两个 preload、服务进程、截图补拍入口），**等每一份的首轮构建真正宣告完成**后拉起 Electron，之后监听产物目录做整应用重启；渲染层热更新由 Vite HMR 提供
  - 就绪信号是 vite 打完一轮构建后打的 `built in NNms.` 那一行，**不是**「产物文件存在」：`output/command` 跨会话留存，上一次的 `index.js` / `service-main.mjs` 还在，用文件存在性当条件会在开跑那一瞬就成立，Electron 于是先拿旧包起来、等下首轮构建落盘再被当成「人改了代码」重启一次，用户看到的就是窗口先出现、被杀死、再出现
  - 顺带一提，因为要读子进程 stdout，`stdio` 从 `inherit` 改成了管道转发，vite 检测不到 TTY 就不再上色
- 生产构建由 Vite 直接产出静态产物，不再依赖开发期插件

### electron-builder

- 打包成 macOS `.dmg` / `.app`、Windows `.exe`、Linux `.AppImage` / `.deb`
- 所有东西都在 `app.asar` 一个文件里：`output/command/` 的 `index.js`、`preload.js`、`service-main.mjs` 与全部 chunk，`output/render/`，以及迁移基线 `packages/core/drizzle`。`node_modules` 被 `files` 里的 `!node_modules` 排除（里面只有 `@one-switch/*` 的 TS 源码与测试，运行时无人引用），细节与坑见 [packaging.md](../platform/packaging.md) §5.7
- macOS 无付费证书阶段使用显式 ad-hoc 签名；`afterPack` 必须对完整 `.app` 执行严格签名校验
- ad-hoc 签名只保证应用包内部完整性，不提供开发者身份信任，也不能提交 Apple 公证
- GitHub Release 必须附带 DMG 的 SHA-256 文件和“隐私与安全 > 仍要打开”的首次安装说明
- 未来购买 Apple Developer Program 后，替换为 Developer ID Application 签名和 Apple notarization；不得把免费 Apple Development 证书用于公网分发
- 自动更新已实现：`apps/app/source/updater.ts` 使用 `electron-updater`，支持检查、手动下载、进度、安装和状态广播；生产环境启动后静默检查，开发环境无更新元数据时显示友好状态
- 平台差异只有两处，`updater.ts` 里不该再有第三处平台判断：Windows / Linux 走完整链路（下载 → 点击安装，未点安装时由 `autoInstallOnAppQuit` 在退出时安装）；macOS 因 ad-hoc 签名不被 Squirrel.Mac 接受，只保留「检查 → 前往对应的 DMG / Release 页」的手动路径
- `downloadUpdate()` 返回 `'download-complete' | 'manual-download' | 'downloading' | 'failed'` 而不是布尔值：macOS 打开下载页是「按预期做完」，不能和「下载失败」共用 `false`，否则界面会弹出假报错
- 跨应用大版本（`isMajorUpgrade`：大版本号不同）**只能手动更新**：`downloadUpdate()` 直接返回 `'manual-download'`，`installUpdate()` 也走发布页而不是 `quitAndInstall`；界面把按钮换成「前往下载新版本」并给出一行说明。理由是大版本变更必然伴随破坏性换代（数据库 schema 代次加一，旧库不再被读），自动装上去等于在用户毫无准备时把配置甩在一张空表旁边。版本号解析不出来时保守按「跨大版本」处理
- 跨大版本的手动路径与 macOS 的手动路径共用同一个返回值，但两者不可能同时成立：`resolveManualInstallReason()` 把「为什么转去发布页」拆成 `manual-macos-install` / `major-version-manual-update` / `update-not-downloaded`，日志里能直接分辨是哪一种
- 同一平台的更新元数据里有多个文件（Windows 的 fat exe / x64 / arm64、macOS 的 zip / DMG），`preferredAsset` 按当前 `process.platform` 与 `process.arch` 挑出该下的那个，不能直接取 `files[0]`
- 下载完整性依赖更新元数据中的 SHA-512。`verifyUpdateCodeSignature` 只对 Windows 的 `NsisUpdater` 生效，不要在 `initialize()` 里无条件设为 `false`：它既是空操作，又会让人误以为 macOS 的校验已被关掉。启用正式 Developer ID 签名与 Apple notarization 后才谈恢复 macOS 的自动安装。

## 开发流程

以下命令与根目录 `package.json` 的 scripts 一致，实现落在各包 `scripts/`（跨包编排在 `packages/toolkit/scripts/`）：

1. `pnpm dev` — 启动开发会话（只跑桌面应用链路：`@one-switch/app` + `@one-switch/console`，实际编排在 `apps/app/scripts/dev.mjs`）
   - `pnpm dev:all` — 四份一起跑（再加官网 `@one-switch/www` 与文档站 `@one-switch/docs`）
   - `pnpm dev:preview` / `pnpm dev:www` / `pnpm dev:docs` — 只起渲染层 / 官网 / 文档站
2. `pnpm build` — 按 turbo 任务图依次构建 `contracts` → `core` → `console` / `app`
3. `pnpm typecheck` — TypeScript 类型检查
4. `pnpm lint` — ESLint 检查（含代理分层与包边界守卫）
5. `pnpm test` — 运行完整 Vitest 测试
6. `pnpm release:win`、`pnpm release:mac`、`pnpm release:linux` — 构建对应平台发布包

### 提交信息

格式是 `type(scope): summary`，summary 用**祈使句**、不带句号、不超过一行；破坏性变更在 type 后加 `!`，并在正文里写 `BREAKING CHANGE:`。type 取自 `feat` / `fix` / `perf` / `refactor` / `polish` / `style` / `docs` / `chore` / `ci` / `build` / `test` / `revert`——这张表同时是 `apps/app/scripts/release-notes.mjs` 的分组依据（见 [packaging.md](../platform/packaging.md) 的发布说明一条），新增或改名必须两边一起改。

**主题与正文一律用英文，不用中文。** 三条理由，任何一条单独成立：

- **发布说明直接由提交生成，不手工维护。** `release-notes.mjs` 把提交标题原样搬进 GitHub Release，而说明文字固定英文（脚本注释里写着「提交主题按约定就是英文」）。中文提交会让每一版说明变成中英混排，用户点下载前看到的是半句中文半句英文。
- **提交信息是给 `git log` 读的。** 排障时 `git log --grep`、`git blame`、`git bisect` 的上下文都在终端里，与代码里的标识符、日志、注释同一种语言，扫读时不用在两种语法之间切换。
- **这是不可逆的一次性成本。** 提交写完就进了历史，改成英文要重写历史并强推（见下），而写的时候只是换个语言。

中文只出现在**面向人的解释性文档**里——本目录、README、代码注释。提交信息不在此列：它是一份要被机器解析、被 diff 工具逐行比对的记录。

仓库没有 `commitlint` 之类的钩子，规则靠提交时自查与评审。要回头看有没有漏网的，`git log --format='%s' | LC_ALL=C grep '[^ -~]'` 能一次列出所有含非 ASCII 字符的标题；发布前 `pnpm release:notes` 预览一遍说明，混进去的中文标题会在那里原形毕露。

改写已推送的提交信息意味着重写历史，`main` 上必须用 `git filter-branch --msg-filter`（或 `git rebase -i --exec`）后 `git push --force-with-lease`，并事先确认没有别人在这条线上工作——改写后所有提交哈希都会变，别人的分支会立刻分叉。改之前先用 `git rev-parse HEAD^{tree}` 记下树哈希，改完对一遍：只改信息不该改变任何一个字节的内容。

## 决策回顾

1. **代理服务纯 Node 化**：不依赖 Electron，可独立测试、未来抽 CLI
2. **管理 API 走 HTTP**：React UI 和未来 CLI/Web 控制台复用同一套 API
3. **原生 http 不引入框架**：减少依赖、完全控制流式行为
4. **轻量外部 Store 管理共享状态**：集中缓存 Provider、健康状态、`default` 逻辑模型和设置，避免页面重复请求与轮询闪烁
5. **shadcn/ui + Tailwind**：组件按需复制、体积小、定制灵活
6. **Vite 按目标分构建**：控制台、主进程、preload 各一份配置，各自只解决一个问题
