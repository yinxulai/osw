# Server 架构设计

> **迁移已完成**：管理服务由 `@taicode/common-server` 的 `defineServer` /
> `defineStore` / `defineConfig` / `defineClient` / `defineService` /
> `definePlugin` / `defineRouter` 装配，旧自研 `node:http` 分发已删除。
> 单元映射、当前 110 条路由盘点、插件顺序与验收标准见
> [define-server-web-refactor.md](./define-server-web-refactor.md)。本文描述当前结构与
> 不变的生命周期约束。

## 设计目标

`packages/core/source` 是一个本地模块化服务，当前由 Electron 主进程使用，并服务于测试。它不依赖 Electron，之后作为核心包同时服务于 CLI 与 App，包边界与阶段划分见 [packaging.md](../platform/packaging.md) 与 [tech-architecture.md](./tech-architecture.md)。当前优先让代码按能力聚合、职责清楚，不为尚未出现的复杂度预设完整的领域驱动目录。

遵循四条规则：

1. 根目录只保留稳定入口，不放具体业务能力。
2. 代码先按能力归属，再按真实复杂度拆文件。
3. HTTP、SQLite、Keychain 等技术细节不主导业务目录。
4. 模块级可变状态逐步迁移到显式实例，由 Runtime 持有。

## 模块划分

Server 分为五块：

| 模块 | 职责 | 包含内容 |
| --- | --- | --- |
| `runtime` | 进程级组装与生命周期 | ServerRuntime、管理服务与代理服务的启动、停止和失败回滚 |
| `server` | 管理服务组合根与 HTTP 单元 | `defineServer`、store / config / client / service / plugin 与 `defineRouter` 路由 |
| `management` | 配置管理领域实现 | Provider 传输、云同步、任务、诊断、实时流，以及被插件复用的静态托管与凭证实现 |
| `proxy` | 模型请求代理能力 | 协议识别、路由、转发、认证、健康冷却、重试和请求日志 |
| `database` | 持久化层 | SQLite、Drizzle schema、按领域拆分的 store |
| `infrastructure` / `security` | 系统技术适配 | Keychain、Host validation，以及未来可复用的系统适配器 |

健康冷却当前只服务于代理切换，因此属于 `proxy`，不单独建立 `reliability`。RequestLog 和 Attempt 由代理请求产生，也先归入 `proxy`。只有当它们形成独立生命周期或被多个能力共同使用时，才提升为一级模块。

## 当前实际目录

```text
packages/core/source/
├── index.ts
├── runtime/server-runtime.ts
├── server/                             # 管理服务：common defineServer 组合根
│   ├── app.ts                          # defineServer({ stores, configs, clients, services, plugins, routes })
│   ├── index.ts / entries.ts           # 定义导出 + startManagementServer / stopManagementServer 适配
│   ├── stores/database.ts              # defineStore：持有已初始化的数据库句柄
│   ├── configs/{runtime,server}.ts     # defineConfig：运行参数 / 监听与凭证策略
│   ├── clients/{outbound,secrets,telemetry}.ts # defineClient：出站连接器、密钥库、遥测
│   ├── services/*.ts                   # defineService：catalog / relations / router / settings / diagnostics / runtime-control / …
│   ├── units.ts                        # 本地 unit 登记，供测试 harness 还原依赖图
│   ├── plugins/                        # definePlugin：管理口令、静态托管、开发路径、请求日志
│   └── routes/                         # defineRouter，按域分组后由 index.ts 汇总
│       ├── catalog/                    # Provider、ProviderModel、模型
│       ├── relations/                  # 绑定关系、请求重写规则
│       ├── operations/                 # 设置、代理生命周期、开发种子
│       ├── observability/              # 运行日志、请求日志、统计
│       ├── router/                     # 路由工作台：工作流图 / 规则表与各自试跑
│       └── diagnostics/                # 模型测试、协议发现、出站代理测试
├── management/                         # 仅保留被插件复用的实现细节
│   ├── token-file.ts                   # 凭证文件：数据目录里的 0600 文件
│   ├── token.ts                        # 凭证生成 / 读取
│   ├── gateway/console-host.ts         # 静态托管 + 入口凭证注入（consoleHost 插件复用）
│   ├── gateway/loopback.ts             # `Host` 头是不是回环（凭证注入判据）
│   ├── infrastructure/                 # 日志缓冲、实时流、任务流
│   ├── tasks/                          # 任务队列
│   ├── diagnostics/                    # 诊断执行器
│   ├── cloud-sync/                     # 云同步 service
│   └── provider-transfer/              # 供应商包导入导出
├── proxy/                              # 分层代理链路，分层契约见 ../proxy/proxy-engine.md
│   ├── contracts/                      # 层间接口与类型
│   ├── kernel/                         # 与协议无关的搬运内核
│   ├── request/ response/ upstream/    # 请求解析、响应产出、上游交互
│   ├── routing/ planners/ execution/   # 路由决策、尝试规划、尝试执行
│   ├── protocols/ adapters/ local/ transports/ # 协议描述、转换适配、本地端点、传输
│   ├── modifiers/ observers/           # 修改器链与观察者
│   ├── request-rewrite/ capabilities/  # 请求重写、能力探测
│   ├── observability/                  # 日志、用量与观测
│   └── runtime/                        # 代理服务装配与生命周期
├── database/                         # SQLite + Drizzle 持久化层（两个库、两份 schema）
│   ├── index.ts                      # 双句柄、两条迁移链、启动清理孤儿健康行
│   ├── config-schema.ts              # 用户配置（12 张表）
│   ├── data-schema.ts                # 观测数据（10 张表）
│   ├── provider-store.ts / model-store.ts / logical-model-store.ts
│   ├── settings-store.ts / workflow-store.ts / route-rule-store.ts / request-rewrite-rule-store.ts
│   ├── health-store.ts / request-log-store.ts / analytics-store.ts / runtime-log-store.ts
│   └── development-seed.ts
├── infrastructure/{secrets/,security/}
└── security/                          # Host validation 等安全适配
```

当前不存在 `proxy/handler.ts`、`packages/core/source/api/` 或 `infrastructure/database/`。`proxy/` 的分层目录与依赖方向由 `packages/core/scripts/check-proxy-layers.mjs` 在 `pnpm lint` 中强制断言，新增层级或跨层引用会直接失败。

## 依赖方向

```mermaid
flowchart TD
  Electron[Electron / CLI] --> Runtime[runtime]
  Runtime --> Management[management / server]
  Runtime --> Proxy[proxy]
  Management --> Database[database 持久化层]
  Proxy --> Database
  Management --> Infrastructure[infrastructure / security]
  Proxy --> Infrastructure
  Management --> ProxyControl[proxy lifecycle API]
```

依赖约束：

- `index.ts` 只暴露稳定 API，不包含资源初始化细节。
- `runtime` 可以组装所有模块，但不包含 Provider CRUD、路由和转发规则。
- `management` 可以调用代理公开的生命周期控制 API，不应 import 代理内部路由和 transport。
- `proxy` 不依赖 management；它只读取运行所需的配置和密钥。
- `infrastructure` 不反向依赖 runtime、management 或 proxy。
- 新增进程级状态时必须说明所有者，不能默认放进模块级变量。

## 关键调用链

### 管理端口的一条请求

管理端口的**所有**配置（静态产物根、本次启动凭证、运行形态）只由
`server/configs/*` 读一次，插件按声明序拿自己需要的视图。顺序是契约的一部分：

```text
POST /api/provider/create
  -> common startServer(def, { host, port }) # 构造单元、装插件与路由、listen
  -> server/plugins/body-parser.ts           # 1. 正文解析（空正文为 {}，非法 JSON 为 INVALID_JSON）
  -> server/plugins/console-host.ts          # 2. GET/HEAD 静态产物 + SPA 回退（命中即结束）
  -> server/plugins/management-auth.ts       # 3. CORS → 预检 → 路径/方法 → 凭证 → 开发种子门
  -> server/plugins/request-log.ts           # 4. 请求完成日志分级
  -> server/routes/…                         # 5. defineRouter 业务路由
```

静态托管插件必须排在凭证插件之前：页面从自己的端口加载时不应经过 API 凭证门。
业务路由全部声明 `access: 'public'`，由 `management-auth` 插件统一守门；管理端口
没有账号体系，只有一枚进程级口令。

凭证那一步在正式形态下**没有例外**：不区分浏览器与本机进程，也不存在开发形态的读取口。凭证本身由服务写在 `<dataDir>/management.token`（`management/token-file.ts`，`0600`），`stop` / `status` 从那读。

开发形态是唯一的例外：`environment === 'development'` 时
`server/plugins/management-auth.ts` 跳过凭证检查，让 Vite 页面、调试脚本与自动化脚本
不必先去读凭证就能调接口。路径与方法判据不变，正式形态（含命令行 `osw start`）仍然
fail-closed；生产形态只有 `/api/development/seed` 固定表现为 404。

### 创建 Provider

```text
POST /api/provider/create
  -> server/routes/catalog/providers.ts
  -> server/services/catalog.ts
  -> infrastructure/secrets/secret-store.ts
  -> database/provider-store.ts
  -> common response envelope
```

密钥写入与 Provider 保存的补偿逻辑属于 `server/routes/catalog/providers.ts`，数据访问
由 `server/services/catalog.ts` 暴露给路由，不应回到通用 HTTP 分发层。

### 转发模型请求

```text
Client request
  -> proxy/runtime/server.ts
  -> proxy/request/                     # 入口匹配、请求解析
  -> proxy/routing/ + planners/         # 路由决策、尝试规划
  -> proxy/execution/                   # 候选尝试编排与重试
  -> proxy/protocols/ + adapters/       # 协议描述与转换适配
  -> proxy/transports/http.ts           # 上游请求与响应帧
  -> proxy/response/                    # 帧到客户端响应的产出
  -> proxy/observability/ + database/request-log-store.ts
  -> Client response
```

`proxy/request/` 负责入口解析，`proxy/execution/` 负责编排候选尝试；协议注册、协议转换、传输、响应管线和观测分别由对应模块负责。当前协议范围以 `packages/contracts/source/protocols.ts` 为准，包含 `openai-completions`、`openai-responses`、`anthropic-messages` 与 `google-gemini`；Gemini 目前只有原生适配器与生成接口，不参与协议转换。

## 生命周期

`packages/core/source/index.ts` 是对外生命周期入口，仅负责持有和转交唯一的 `ServerRuntime` 实例；实际的数据库、management、proxy 启停顺序、失败回滚和资源释放由 `packages/core/source/runtime/server-runtime.ts` 编排。

```mermaid
stateDiagram-v2
  [*] --> created
  created --> starting: start()
  starting --> running: management + proxy ready
  starting --> stopped: 启动失败并回滚
  running --> stopping: stop()
  stopping --> stopped: 资源释放完成
  stopped --> starting: start()
```

- 代理停止或重启不影响管理服务。
- 启动失败必须关闭已经启动的监听器和数据库。
- 停止操作保持幂等。
- 两个监听器均为实例，由 `ServerRuntime` 持有，不使用模块级可变状态。

## 结构约定

1. 两个监听器均为实例，由 `runtime/server-runtime.ts` 持有，不使用模块级可变状态；启动失败必须回滚已启动的监听器与数据库。
2. 管理 API 按 Provider、LogicalModel、ProviderModel、关系、配置、日志、分析和运行时控制分域，每条路由是一个 `defineRouter`，统一由 `server/app.ts` 的 `defineServer({ routes })` 汇总。路由只能通过 `routeGroup` 声明显式 `uses`，handler 只消费 `context.configs` / `context.clients` / `context.services`；`lint:layers` 的 server 架构检查会阻止路由直连下层或服务伪造依赖注入。
3. 代理入口解析、路由决策、尝试规划与执行、协议描述与适配、传输、响应产出、修改器、请求重写和观测拆为 `proxy/` 下的独立分层目录，分层契约见 [proxy-engine.md](../proxy/proxy-engine.md)。
4. SQLite 代码统一在 `database/`，并按 Provider、Model、LogicalModel、Settings、Health、Request Log、Analytics 拆分 store。
5. 控制台由 `web/app.ts` 的 `defineWeb` 装配，`web/routes.tsx` 声明页面树，
   `web/shell.tsx` 组装外壳；页面业务仍按 `api/`、`data/`、`hooks/`、`pages/*/lib/` 分域。
6. 不保留兼容 facade、re-export、旧 API 别名、旧领域名称或双读双写。

验证命令以根目录 `package.json` 的 scripts 为准；文档更新不代替最终验证执行。
