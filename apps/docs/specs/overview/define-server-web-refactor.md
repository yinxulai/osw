# defineServer / defineWeb 重构设计

> 状态：已完成并验证（2026-12-16）。
> 分支：`codex/define-server-web`。
> 目标：把 one-switch 的管理服务与控制台整体迁移到 `taicode/common` 的
> `defineServer` / `defineWeb` 组合根，一次性替换旧的 HTTP 分发与 TanStack
> 路由，不保留历史兼容。

## 1. 背景与目标

one-switch 重构前的管理服务是一套自研的 `node:http` 分发：

```text
management/server.ts (listen/close)
  -> management/gateway.ts (静态 -> CORS -> 预检 -> 路径/方法 -> 凭证 -> 开发路径 -> 路由)
  -> management/router.ts (HttpRouter 匹配 + parseJsonBody + error-handler)
  -> management/routes/<domain>/*.ts (每个 handler 直接 sendSuccess/sendError)
```

控制台重构前使用 TanStack Router + 自研 `mountShell`。

本次重构把两端都收敛到共同框架：

- 服务端：`defineServer` / `defineStore` / `defineConfig` / `defineClient` /
  `defineService` / `definePlugin` / `defineRouter`。
- 控制台：`defineWeb` / `defineClient` / `defineService` / `defineStore` /
  `defineRoute` / `defineWebShell` / `mountWebApp`。

目标不是「再包一层」，而是让**单元装配、鉴权、响应信封、OpenAPI、路由声明**
都由同一份定义驱动：`startServer` / `createTestServer` / `generateOpenApi`
消费同一个 `defineServer` 产物，控制台的 `startWebApp` / `mountWebApp` 消费
同一个 `defineWeb` 产物。

### 非目标

- 不改业务语义：Provider / LogicalModel / ProviderModel / 关系 / 路由工作台 /
  请求重写 / 客户端配置 / 云同步 / 诊断 / 任务 / 观测的行为保持不变。
- 不改 HTTP 路径、不改页面路径、不改页面分组与名称。
- 本阶段不做视觉样式重构；样式重构是后续独立阶段，沿用本次留下的页面结构。
- 不为旧导出、旧响应字段、旧路由文件保留兼容层。

## 2. 重构前盘点（历史）

### 2.1 管理 API

`packages/core/source/management/routes` 下共 109 条业务路由：108 条 `POST`、
1 条 `GET`（`/api/telemetry/preview`）。按域分布：

| 域 | 条数 | 文件 |
| --- | --- | --- |
| Provider | 10 | `catalog/providers.ts` |
| LogicalModel | 6 | `catalog/models.ts` |
| ProviderModel + SchedulingPolicy | 9 | `catalog/provider-models.ts` |
| 关系 CRUD | 19 | `relations/relations.ts` |
| 请求重写规则 | 8 | `relations/request-rewrite-rules.ts` |
| 路由工作台（graph / rules / run） | 10 | `router/graph.ts`、`router/rules.ts`、`router/run.ts` |
| 设置 / 运行控制 / 遥测 / 存储 / 开发 | 14 | `operations/*` |
| 客户端配置 | 9 | `operations/client-config.ts` |
| 云同步 | 5 | `operations/cloud-sync.ts` |
| 日志 / 统计 / 请求日志 | 11 | `observability/*` |
| 诊断 | 3 | `diagnostics/*` |
| 任务 | 5 | `routes/tasks.ts` |

**流式路由**（不走普通 JSON 信封，必须用 `raw((reply) => …)`）：

- `POST /api/tasks/stream`（`application/x-ndjson`）
- `POST /api/request-log/live/stream`（`application/x-ndjson`）
- `POST /api/live-metrics/stream`（`application/x-ndjson`）

`GET /api/telemetry/preview` 是本项目唯一的 GET 业务路由。

### 2.2 控制台

重构前入口：`packages/console/source/main.tsx` 用 TanStack `RouterProvider` +
`mountShell('root', …)`。业务路径（见 `routing/routes.ts`）：

```text
/                       -> 按 onboarding 状态重定向
/onboarding
/router
/logical-models
/model-management
/overview
/overview/:providerId
/request-logs
/request-rewrite-rules
/client-config
/client-config/:clientKey
/logs
/runtime-settings
```

共 13 个页面节点（含 2 个参数页面）。控制台另有托盘面板入口
`packages/console/source/tray.tsx`，它需要独立的 common-web 装配，不能与主窗口
共享 `mountShell`。

`@tanstack/react-router` 直接出现在 23 个源文件中；迁移面集中在
`routing/`、`App.tsx`、页面里的 `Link` / `useNavigate` / `useRouterState` /
`useMatchRoute`。

### 2.3 传输契约

重构前的响应信封：

```jsonc
// success
{ "success": true, "data": { } }
// error
{ "success": false, "errorCode": "NOT_FOUND", "errorMessage": "…", "errorParams": { } }
```

迁移后使用 common 的统一信封：

```jsonc
// success
{ "status": "SUCCESS", "message": "ok", "data": { } }
// error
{ "status": "RESOURCE_NOT_FOUND", "message": "…", "data": null }
```

`status` 承载**稳定错误码**（等价于旧 `errorCode`），界面按错误码取本地化模板，
模板无法填充时退回服务端英文 `message`。错误信封不再携带插值参数。

HTTP 状态码保留语义：

- `AppError` / `UserError` / `SystemError` 带合法 `statusCode`（400–599）时原样透出，
  因此 401、404、409、499、502、504 等状态仍可用于调用方和监控；
- 没有合法 `statusCode` 时，`UserError` 回落 400，`SystemError` 回落 500；
- 请求 schema 校验失败和顶层 `ZodError` 统一为 400 + `status: "VALIDATION_ERROR"`；
- 未识别错误回落 500 + `status: "INTERNAL_ERROR"`，不泄露内部异常消息。

## 3. 目标结构

### 3.1 服务端（当前实现）

```text
packages/core/source/server/
├── app.ts                 # defineServer 组合根（唯一装配入口）
├── index.ts               # 导出 server 定义
├── entries.ts             # startManagementServer / stopManagementServer 适配
├── runtime-state.ts       # 宿主写入的进程级运行参数
├── units.ts               # 本地 unit 定义登记（供测试 harness 装配）
├── testing.ts             # 按 route uses 递归装配依赖图的 route harness
├── test-routes.ts         # 仅测试使用的路由
├── http/
│   └── envelope.ts        # 静态托管 / hijack 流使用的错误信封
├── stores/
│   └── database.ts        # defineStore，持有已初始化的数据库句柄
├── configs/
│   ├── runtime.ts         # 进程级运行参数（环境、静态根、凭证、数据目录）
│   ├── server.ts          # 框架约定的 cookie / serverUrl / domain 最小配置
│   └── index.ts
├── clients/
│   ├── outbound.ts        # defineClient：出站连接器
│   ├── secrets.ts         # defineClient：本机密钥存储
│   ├── telemetry.ts       # defineClient：遥测发送
│   └── index.ts
├── services/
│   ├── catalog.ts         # Provider / LogicalModel / ProviderModel / Scheduling
│   ├── relations.ts       # 关系 CRUD + 请求重写规则
│   ├── router.ts          # graph / rules / run
│   ├── settings.ts        # settings / storage
│   ├── client-config.ts
│   ├── cloud-sync.ts
│   ├── observability.ts   # logs / analytics / request logs / live streams
│   ├── tasks.ts
│   ├── diagnostics.ts
│   ├── runtime-control.ts
│   ├── development.ts
│   ├── telemetry.ts
│   └── index.ts
├── plugins/
│   ├── body-parser.ts     # 空白正文 `{}` / 非法 JSON / 不设大小上限
│   ├── console-host.ts    # 静态控制台 + SPA 回退 + token 注入
│   ├── management-auth.ts # CORS / 预检 / 路径与方法 / 凭证 / 开发种子门
│   ├── request-log.ts     # 请求生命周期日志分级
│   └── index.ts
├── routes/
│   ├── catalog/*.ts       # defineRouter 数组
│   ├── relations/*.ts
│   ├── router/*.ts
│   ├── operations/*.ts
│   ├── observability/*.ts
│   ├── diagnostics/*.ts
│   ├── tasks.ts
│   ├── define.ts          # routeGroup：所有业务路由的唯一声明入口
│   └── index.ts           # 汇总所有路由数组
```

装配顺序由框架固定：`stores → configs → clients → services → plugins → routes`。
框架内置路由（`/`、`/health`、`/system/health`、`/system/info`、
`/system/openapi`）**不得**在业务路由里重复声明。

每个 `services/*.ts` 都是真实的 `defineService` 工厂，没有只做转发的空壳：
持久化能力由 `context.stores.database` 注入数据库句柄后创建对应 store；需要其他
服务或外部能力的工厂，通过 `uses` 显式声明，并只从 `context.services.*` /
`context.clients.*` 取依赖。任务队列与运行期代理控制仍封装宿主进程已有状态，同时把
catalog / settings / outbound 等可替换依赖注入。诊断、云同步、供应商导入导出和客户端
配置的领域实现留在各自目录，由 `server/services/` 负责组合，而不是把数据库或基础设施
句柄直接暴露给路由。

`units.ts` 在调用 common-server 原生定义后，把定义与 `init` 登记到本地 `WeakMap`。
生产装配仍消费 common-server 返回的原生 unit；登记只供 `testing.ts` 读取，使路由测试
能按 `uses` 递归装配真实依赖图。harness 支持 store/config/client/service overrides，
每次请求重新构造单元值与上下文，执行真实请求 schema，并处理普通 JSON、`raw`、
`created` 与流式响应。

#### 单元映射

| 单元 | 职责 | 依赖 |
| --- | --- | --- |
| `stores.database` | 返回 `initDatabases` 初始化好的数据库句柄；`dispose` 不重复关库 | env |
| `configs.runtime` | 数据目录、运行形态、端口、静态根、凭证策略 | env |
| `configs.server` | 框架读取的 `cookieNames` / `serverUrl` / `domain`（管理端口不需要登录 cookie，给最小实现） | — |
| `clients.outbound` | 暴露出站连接器工厂、网络客户端与连通性判断 | — |
| `clients.secrets` | 按需访问本机密钥库 | — |
| `clients.telemetry` | 暴露遥测上报、追踪与预览 | — |
| `services.catalog` | Provider / LogicalModel / ProviderModel / Scheduling / Health、导入导出 | database, secrets, telemetry |
| `services.relations` | 关系 CRUD、请求重写规则与试跑 | database, telemetry |
| `services.router` | Router graph / rule store 与工作流试跑 | database, telemetry |
| `services.settings` | Settings、存储用量、出站代理设置校验 | database, outbound, telemetry |
| `services.clientConfig` | 客户端配置与版本历史 | database, catalog, settings |
| `services.cloudSync` | 云同步、快照导出与导入 | catalog, settings, secrets |
| `services.observability` | 日志、统计、请求日志与实时流 | database, relations |
| `services.tasks` | 任务队列与任务流 | —（宿主进程任务队列） |
| `services.diagnostics` | 模型连通性、模型列表抓取与出站代理测试 | catalog, outbound, secrets |
| `services.runtimeControl` | 代理启停/重启、手选模型、健康与网络状态 | catalog, settings, outbound |
| `services.development` | 开发夹具种子 | database, secrets |
| `services.telemetry` | 遥测预览与上报入口 | telemetry |
| `plugins.bodyParser` | 统一正文解析：空正文为 `{}`，非法 JSON 为 `INVALID_JSON` | — |
| `plugins.managementAuth` | `/api/*` 凭证门（生产 fail-closed，开发旁路） | config |
| `plugins.consoleHost` | `GET/HEAD` 静态产物 + SPA 回退，必须排在凭证门之前 | config |
| `plugins.requestLog` | 请求开始/结束日志分级 | — |

#### 依赖边界守卫

`packages/core/scripts/check-server-architecture.mjs` 已接入根 `lint:layers` 与
`pnpm lint`，静态断言：

- 所有 store / config / client / service 都已在 `server/app.ts` 注册；
- 路由只能通过 `routeGroup` 声明，不得空 `uses`、不得直接暴露 store，且每个声明的
  单元都必须已注册并在该文件中通过 `context.*` 实际使用；
- `server/routes/**` 不得直接导入 database、infrastructure、management、proxy、
  telemetry 或 client-config，也不得调用全局数据库句柄或裸 `.parse()`；
- service 不得调用 `getConfigDb()` / `getDataDb()`，每个声明的依赖都必须在工厂里被
  实际读取，不能用“声明归声明、实现直接走全局”的方式绕过依赖注入。

#### 访问策略

管理端口不是账号体系，只有一枚进程级管理口令。因此所有业务路由声明
`access: 'public'`，由 `plugins.managementAuth` 统一守门；这与 common 的
「路由只声明策略，网关统一执行」一致，也避免了为管理端口伪造角色体系。

守门顺序（与重构前等价，不可重排）：

1. `body-parser` 解析请求正文（不参与路径鉴权）。
2. 静态控制台（`GET`/`HEAD` 且非 `/api`）——命中后 `reply.hijack()`，不经过凭证门；
   `/health` 与 `/system/*` 留给框架。
3. `OPTIONS`——CORS 预检 204。
4. 非 `/api/`——框架路径放行，其余 404。
5. 非 `POST`（唯一例外是 `GET /api/telemetry/preview`）——405。
6. `/api/*` 凭证校验——生产形态 fail-closed，开发形态旁路。
7. 生产形态 `/api/development/seed`——404；开发形态才允许进入对应业务路由。
8. 业务路由与统一响应信封。

#### 生命周期

`startManagementServer(options)` 保留给 `ServerRuntime` 的调用形状，但内部改为：

```text
构造 server 定义 -> common startServer(def, { host, port })
  -> 成功监听后写 management.token（0600）
  -> 返回底层 node Server（供 ServerRuntime 读 listening/closeAllConnections）
stopManagementServer()
  -> 先删 token 文件，再 app.close()
```

管理服务与代理服务仍是两个独立监听器，由 `ServerRuntime` 分别启停。实例锁、
数据库初始化、出站连接器、遥测、代理启动与失败回滚都留在 `ServerRuntime`，
不搬进 `defineServer`。

### 3.2 控制台

```text
packages/console/source/web/
├── app.ts                 # defineWeb(browserPlatform, { stores, clients, services, routes, shell })
├── clients/
│   └── management.ts      # defineClient：管理 API fetch + token + base 解析
├── services/
│   ├── app-state.ts       # 语言 / 主题 URL 覆盖
│   └── ui.ts              # 侧边栏、测试面板等本机偏好
├── stores/
│   └── preferences.ts     # 登记 localStorage 偏好
├── search.ts              # defineSearch：lang / theme / range / q
├── routes.tsx             # defineRoute 路由树
├── shell.tsx              # defineWebShell：AppLayout + Providers
└── main.tsx               # mountWebApp + HMR
```

页面组件保留在 `pages/`，只把「路由声明」从 TanStack 文件树换成
`defineRoute` 树；页面内部 `Link` / `useNavigate` 换成 common-web 的
`Link` / `useNavigate`，面包屑从 `useMatches()` 换成
`useRouteMatch()?.chain`。

实时请求、实时指标、任务与页面临时数据仍由 `data/`、`store/` 的 React 绑定层承载，
没有为了凑齐目录把它们搬进 `web/services/`。`web/` 只登记真正由 common-web
组合根消费的偏好 store、管理客户端和语言 / 外观 service。

#### 页面映射

| 当前路径 | defineRoute 路径 | 说明 |
| --- | --- | --- |
| `/` | `/` | 入口，按 onboarding 状态重定向 |
| `/onboarding` | `/onboarding` | 全屏特殊层 |
| `/router` | `/router` | 路由工作台 |
| `/logical-models` | `/logical-models` | |
| `/model-management` | `/model-management` | |
| `/overview` | `/overview` | `range` search 需在此声明 |
| `/overview/:providerId` | `/overview/:providerId` | `range` search 同样声明 |
| `/request-logs` | `/request-logs` | |
| `/request-rewrite-rules` | `/request-rewrite-rules` | |
| `/client-config` | `/client-config` | |
| `/client-config/:clientKey` | `/client-config/:clientKey` | |
| `/logs` | `/logs` | |
| `/runtime-settings` | `/runtime-settings` | |

要点：

- 语言与主题仍是查询串（`?lang=zh-CN&theme=dark`），不进入路径；
  由 `services.app-state` 在导航后同步到 `<html>` 与 `document.lang`。
- common-web 的 search **不继承父级**，`range` 必须在 overview 的 index 与
  detail 两个节点各自声明。
- `use-appearance.ts` 通过 `router.current()` 取得当前路径，再与现有 search 合并后
  `replace`；common-web 没有 TanStack 那种相对 `to: '.'` 语义。
- 托盘面板单独 `defineWeb` + `mountWebApp`，不复用主窗口 shell。
- 菜单栏/托盘与主窗口共享实时请求、指标、任务等既有数据层实现；托盘不复制一套业务
  请求逻辑。

#### 控制台 API 客户端

`api/client.ts` 改为消费新信封：

```ts
interface ApiResponse<T> {
  status: string
  message: string
  data: T
}
```

成功判定改为 `status === 'SUCCESS'`；错误码取 `status`；诊断文案取
`message`；载荷取 `data`。`unwrap.ts` / `errors.ts` / mocks / tests /
locales 同步更新。

## 4. 重构前结构／删除清单（历史）

服务端：

- `management/http-router.ts`（`HttpRouter`、`normalizePathname`、测试请求）
- `management/router.ts`（`handleApiRequest`）
- `management/gateway.ts` 及其 `gateway/access.ts`、`gateway/development.ts`
  （逻辑迁入插件；`console-host.ts`、`loopback.ts` 作为插件实现细节保留）
- `management/core/response.ts`（`sendSuccess` / `sendError` /
  `sendManagementError`）
- `management/core/error-handler.ts`（由 common 错误映射取代）
- `management/core/request-body.ts`（由 defineRouter 的 `request.body` 取代）
- `management/routes/*` 的 `new HttpRouter().post(...)` 注册方式

控制台：

- `routing/router.tsx`（TanStack 路由树）
- `routing/history.ts`（自研 history 包装）
- `shell/providers.tsx` 的 `mountShell`
- `@tanstack/react-router` 依赖与所有 `Link` / `useNavigate` /
  `useRouterState` / `useMatchRoute` 用法
- TanStack 模块增强（`routing/router.tsx` 中的 `declare module`）

迁移完成后，`@tanstack/react-router` 不再出现在 `packages/console/source`。

## 5. 迁移阶段

### Phase 0：现状与设计（本文件）

- [x] 盘点 109 条 API 路由、13 个页面、流式路由、TanStack 引用面。
- [x] 确定响应信封、错误映射、访问策略、生命周期。
- [x] 产出本设计与任务表。

### Phase 1：服务端地基

- [x] 新建 `server/stores|configs|clients|services|plugins|routes` 骨架。
- [x] `defineServer` 组合根 + `startManagementServer` 适配 common
  `startServer`。
- [x] 管理口令插件（含开发种子门）、静态托管插件、请求日志插件；正文解析由
  `body-parser` 插件统一接管。
- [x] 用 catalog 一组路由打通「defineRouter → service → store」竖切。
- [x] `pnpm --filter @one-switch/core` 类型检查通过。

### Phase 2：服务端全量路由

- [x] 当前 110 条路由（109 POST + 1 GET）全部改为 `defineRouter`，路径与
  `operationId` 保持不变。
- [x] 3 条 ndjson 流改为 `raw((reply) => …)` 并验证 `reply.hijack()`。
- [x] 删除旧 `HttpRouter` / `gateway` / `response` / `error-handler` /
  `request-body`。
- [x] 更新所有受影响的服务端测试到新信封与新错误码。

### Phase 3：控制台地基

- [x] `web/app.ts`、`web/routes.tsx`、`web/shell.tsx`；入口使用 `mountWebApp` + HMR
  `mount.update` / `mount.unmount`。
- [x] `defineClient` 管理 API 客户端与新信封。
- [x] `defineService` / `defineStore` 装配语言、主题与偏好；实时请求、实时指标、任务和
  页面临时数据继续由既有 `data/`、`store/` React 绑定层承载，没有为目录形状重复搬一套。
- [x] 打通 overview 与 `overview/:providerId` 参数页面。

### Phase 4：控制台全量页面

- [x] 13 个页面节点全部挂到 `defineRoute`。
- [x] 替换 23 个文件里的 TanStack 引用。
- [x] 面包屑、Search、ErrorBoundary、Toast、Confirm、Tooltip、live 流迁移。
- [x] 托盘面板独立 `defineWeb` + `mountWebApp` 装配。
- [x] 删除 `mountShell`、TanStack 路由树与直接依赖。

### Phase 5：文档与验证

- [x] 更新 `server-architecture.md`、`console-architecture.md`、
  `tech-architecture.md`。
- [x] `pnpm typecheck` / `pnpm lint` / `pnpm test` / `pnpm build` /
  `pnpm build:cli` 全绿。
- [x] 浏览器与 Electron 冒烟：页面路径、语言、主题、实时流、任务。

验证记录（2026-12-16）：

- 类型检查：`pnpm typecheck` 通过。
- Lint：`pnpm lint` 通过；包边界 526 个文件，服务端架构检查确认 18 个单元已注册、
  22 个 routeGroup 在 30 个路由文件中声明显式依赖，版本 10 份清单一致。
- 测试：399 个测试文件，4961 通过、4 跳过。
- 构建：`pnpm build` 6/6 任务成功（含主进程、preload、服务进程）；
  `pnpm build:cli` 通过。
- 样式差异：相对 `origin/main` 修改的 `.css` / `.scss` / `.sass` / `.less`
  文件数为 0。
- 浏览器冒烟（2026-12-03，`pnpm dev`，控制台 5173、管理 19301、代理 19300）：
  13 个页面节点全部渲染；`?lang=zh-CN&theme=dark/light` 正确落到 `<html>` 的
  `lang` 与 `class`；`/overview/:providerId`、`/client-config/:clientKey` 参数页
  命中；托盘 `tray.html` 独立装配命中并显示实时 TPS/TTFT。

英文 conventional commit、push、开 PR 在交付时完成，PR 描述引用本文件。

### 运行期修复（重构带出的两个非显性点）

- **pino 入口解析**：`defineServer` 引入 Fastify，Fastify 读 `require('pino').symbols`。
  服务进程此前按 Vite 默认的 `browser` 字段把 pino 解析成 `browser.js`，没有
  `symbols`，启动即崩。`apps/app/vite.server.config.ts` 改为
  `resolve.mainFields: ['module', 'main']`，让 Node 服务进程按 Node 入口解析。
- **托盘 dev 路径**：生产态以 `file://` 加载，common-web 用 hash history，命中 `/`；
  开发态以 `http://…/tray.html` 加载，用 browser history，pathname 是 `/tray.html`。
  `tray.tsx` 同时声明 `/` 与 `/tray.html` 两个路由，两种形态都能命中。

## 6. 安全与行为不变量

必须逐条保留并测试：

- 生产形态 API fail-closed：无凭证一律拒绝。
- 开发形态跳过凭证，但路径与方法判据不变。
- 静态控制台与 `OPTIONS` 不要求凭证。
- 生产形态 `/api/development/*` 不存在（404）。
- 管理口令文件只在监听成功后写入，停止时先删文件再关端口。
- 管理服务与代理服务的启停互不影响。
- 实例锁、数据库初始化、出站连接器、遥测、代理启动与失败回滚的顺序不变。
- 流式路由不套信封，断开即释放。

## 7. 验收标准

- 当前 110 条 API 路径全部保留，响应信封统一为 `{ status, message, data }`，
  并保留带语义的 HTTP 状态码。
- `check-server-architecture.mjs` 通过：没有路由直连下层、没有空壳 service、
  没有未使用的依赖声明。
- 13 个页面路径全部保留，`?lang=&theme=` 覆盖仍生效。
- `@tanstack/react-router` 与旧 HTTP 分发代码在源码中不再出现。
- `pnpm typecheck`、`pnpm lint`、`pnpm test`、`pnpm build`、
  `pnpm build:cli` 全部通过。
- 浏览器实测：入口重定向、每个页面、参数页、语言/主题、实时请求、实时指标、
  任务面板、错误页。
- 提交信息为英文 conventional 格式，PR 描述引用本文件。
