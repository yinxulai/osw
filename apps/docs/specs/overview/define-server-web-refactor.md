# defineServer / defineWeb 重构设计

> 状态：设计定稿，进入实施。
> 分支：`codex/define-server-web`。
> 目标：把 one-switch 的管理服务与控制台整体迁移到 `taicode/common` 的
> `defineServer` / `defineWeb` 组合根，一次性替换旧的 HTTP 分发与 TanStack
> 路由，不保留历史兼容。

## 1. 背景与目标

one-switch 现在的管理服务是一套自研的 `node:http` 分发：

```text
management/server.ts (listen/close)
  -> management/gateway.ts (静态 -> CORS -> 预检 -> 路径/方法 -> 凭证 -> 开发路径 -> 路由)
  -> management/router.ts (HttpRouter 匹配 + parseJsonBody + error-handler)
  -> management/routes/<domain>/*.ts (每个 handler 直接 sendSuccess/sendError)
```

控制台则使用 TanStack Router + 自研 `mountShell`。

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

## 2. 当前盘点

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

当前入口：`packages/console/source/main.tsx` 用 TanStack `RouterProvider` +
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

旧的响应信封：

```jsonc
// success
{ "success": true, "data": { } }
// error
{ "success": false, "errorCode": "NOT_FOUND", "errorMessage": "…", "errorParams": { } }
```

目标是 common 的统一信封：

```jsonc
// success
{ "status": "SUCCESS", "message": "ok", "data": { } }
// error
{ "status": "RESOURCE_NOT_FOUND", "message": "…", "data": null }
```

`status` 承载**稳定错误码**（等价于旧 `errorCode`）；HTTP 状态码按 common 规则
统一为 `UserError → 400`、`SystemError → 500`、zod → `400`、未知 → `500`。
旧的 401/404/409 细粒度 HTTP 状态不再作为接口契约，调用方只看 `status`。

## 3. 目标结构

### 3.1 服务端

```text
packages/core/source/server/
├── app.ts                 # defineServer 组合根（唯一装配入口）
├── index.ts               # 导出 server 定义
├── stores/
│   └── database.ts        # defineStore，持有已初始化的数据库句柄
├── configs/
│   ├── runtime.ts         # defineConfig.from：进程级运行参数
│   ├── server.ts          # defineConfig：监听 / 静态根 / 凭证策略
│   └── index.ts
├── clients/
│   ├── outbound.ts        # defineClient：出站连接器
│   ├── telemetry.ts       # defineClient：遥测发送
│   └── index.ts
├── services/
│   ├── catalog.ts         # Provider / LogicalModel / ProviderModel / Scheduling
│   ├── relations.ts       # 关系 CRUD + 请求重写规则
│   ├── router.ts          # graph / rules / run
│   ├── settings.ts        # settings / runtime control / storage
│   ├── client-config.ts
│   ├── cloud-sync.ts
│   ├── observability.ts   # logs / analytics / request logs / live streams
│   ├── diagnostics.ts
│   ├── tasks.ts
│   └── index.ts
├── plugins/
│   ├── management-auth.ts # 管理口令网关（fail-closed，开发形态旁路）
│   ├── console-host.ts    # 静态控制台 + SPA 回退 + token 注入
│   ├── development.ts     # 生产形态隐藏 /api/development/*
│   └── request-log.ts     # 请求生命周期日志分级
├── routes/
│   ├── catalog/*.ts       # defineRouter 数组
│   ├── relations/*.ts
│   ├── router/*.ts
│   ├── operations/*.ts
│   ├── observability/*.ts
│   ├── diagnostics/*.ts
│   ├── tasks.ts
│   └── index.ts           # 汇总所有路由数组
└── entries.ts             # startManagementServer / stopManagementServer 适配
```

装配顺序由框架固定：`stores → configs → clients → services → plugins → routes`。
框架内置路由（`/`、`/health`、`/system/health`、`/system/info`、
`/system/openapi`）**不得**在业务路由里重复声明。

#### 单元映射

| 单元 | 职责 | 依赖 |
| --- | --- | --- |
| `stores.database` | 返回 `initDatabases` 初始化好的数据库句柄；`dispose` 不重复关库 | env |
| `configs.runtime` | 数据目录、运行形态、端口、静态根、凭证策略 | env |
| `configs.server` | 框架读取的 `cookieNames` / `serverUrl` / `domain`（管理端口不需要登录 cookie，给最小实现） | — |
| `clients.outbound` | 包装现有 `createOutboundConnector` 单例 | config |
| `clients.telemetry` | 包装遥测上报 | config |
| `services.catalog` | 包装 provider / model / provider-model / scheduling store | database |
| `services.relations` | 包装关系与请求重写规则 store | database |
| `services.router` | 包装 router graph / rule store 与试跑逻辑 | database |
| `services.settings` | 包装 settings / runtime control / storage | database |
| `services.clientConfig` | 包装客户端配置 service | database, settings |
| `services.cloudSync` | 包装云同步 service | database, settings |
| `services.observability` | 包装日志缓冲、请求日志、统计、实时流 | database |
| `services.diagnostics` | 包装连通性测试、出站代理测试、模型拉取 | outbound |
| `services.tasks` | 包装任务队列 | database |
| `plugins.managementAuth` | `/api/*` 凭证门（生产 fail-closed，开发旁路） | config |
| `plugins.consoleHost` | `GET/HEAD` 静态产物 + SPA 回退，必须排在凭证门之前 | config |
| `plugins.development` | 生产形态下 `/api/development/*` 返回 404 | config |
| `plugins.requestLog` | 请求开始/结束日志分级 | — |

#### 访问策略

管理端口不是账号体系，只有一枚进程级管理口令。因此所有业务路由声明
`access: 'public'`，由 `plugins.managementAuth` 统一守门；这与 common 的
「路由只声明策略，网关统一执行」一致，也避免了为管理端口伪造角色体系。

守门顺序（与旧 `gateway.ts` 等价，不可重排）：

1. 静态控制台（`GET`/`HEAD` 且非 `/api`）——命中即结束，不经过凭证门。
2. `OPTIONS`——CORS 预检 204。
3. 非 `/api/` 或非 `POST`——404/405。
4. `/api/*` 凭证校验——生产形态 fail-closed，开发形态旁路。
5. 生产形态 `/api/development/*`——404。
6. 业务路由。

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
├── app.ts                 # defineWeb(browserPlatform, { stores, clients, services, routes, shell, onError })
├── clients/
│   └── management.ts      # defineClient：管理 API fetch + token + base 解析
├── services/
│   ├── app-state.ts       # 语言 / 主题 URL 覆盖
│   ├── ui.ts              # 侧边栏、测试面板等本机偏好
│   ├── live.ts            # 实时请求 / 实时指标订阅
│   └── tasks.ts           # 任务订阅
├── stores/
│   ├── preferences.ts     # localStorage 偏好
│   └── scratch.ts         # sessionStorage 页面临时数据
├── routes.tsx             # defineRoute 路由树
├── shell.tsx              # defineWebShell：AppLayout + Providers
└── main.tsx               # mountWebApp + HMR
```

页面组件保留在 `pages/`，只把「路由声明」从 TanStack 文件树换成
`defineRoute` 树；页面内部 `Link` / `useNavigate` 换成 common-web 的
`Link` / `useNavigate`，面包屑从 `useMatches()` 换成
`useRouteMatch()?.chain`。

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
- `use-appearance.ts` 里相对的 `to: '.'` 改为基于 `router.current()` 的显式路径。
- 托盘面板单独 `defineWeb` + `mountWebApp`，不复用主窗口 shell。
- 菜单栏/托盘与主窗口共享的服务（实时指标、任务）走同一份 service 实例，
  不各自再建连接。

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

## 4. 旧结构删除清单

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
- [x] 管理口令插件、静态托管插件、开发路径插件、请求日志插件。
- [x] 用 catalog 一组路由打通「defineRouter → service → store」竖切。
- [x] `pnpm --filter @one-switch/core` 类型检查通过。

### Phase 2：服务端全量路由

- [x] 109 条路由全部改为 `defineRouter`，路径与 `operationId` 保持不变。
- [x] 3 条 ndjson 流改为 `raw((reply) => …)` 并验证 `reply.hijack()`。
- [x] 删除旧 `HttpRouter` / `gateway` / `response` / `error-handler` /
  `request-body`。
- [x] 更新所有受影响的服务端测试到新信封与新错误码。

### Phase 3：控制台地基

- [ ] `web/app.ts`、`web/routes.tsx`、`web/shell.tsx`、`web/main.tsx`。
- [ ] `defineClient` 管理 API 客户端与新信封。
- [ ] `defineService` / `defineStore` 承载语言、主题、偏好、实时流、任务。
- [ ] 打通 1 个页面（overview）与 1 个参数页面。

### Phase 4：控制台全量页面

- [ ] 13 个页面全部挂到 `defineRoute`。
- [ ] 替换 23 个文件里的 TanStack 引用。
- [ ] 面包屑、Search、ErrorBoundary、Toast、Confirm、Tooltip、live 流迁移。
- [ ] 托盘面板独立装配。
- [ ] 删除 `mountShell`、TanStack 路由树与依赖。

### Phase 5：文档与验证

- [ ] 更新 `server-architecture.md`、`console-architecture.md`、
  `tech-architecture.md`。
- [ ] `pnpm typecheck` / `pnpm lint` / `pnpm test` / `pnpm build` /
  `pnpm build:cli` 全绿。
- [ ] 浏览器与 Electron 冒烟：页面路径、语言、主题、实时流、任务。
- [ ] 英文 conventional commit、push、开 PR。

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

- 109 条 API 路径全部保留，响应信封统一为 `{ status, message, data }`。
- 13 个页面路径全部保留，`?lang=&theme=` 覆盖仍生效。
- `@tanstack/react-router` 与旧 HTTP 分发代码在源码中不再出现。
- `pnpm typecheck`、`pnpm lint`、`pnpm test`、`pnpm build`、
  `pnpm build:cli` 全部通过。
- 浏览器实测：入口重定向、每个页面、参数页、语言/主题、实时请求、实时指标、
  任务面板、错误页。
- 提交信息为英文 conventional 格式，PR 描述引用本文件。
