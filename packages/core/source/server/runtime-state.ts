import type { RuntimeEnvironment } from '@common/runtime-profile'

/**
 * 进程级运行参数。
 *
 * `defineServer` 是**纯声明**：模块加载时还不知道宿主这次要监听哪个端口、是否托管静态产物、
 * 本次启动的凭证是什么。宿主在 `startManagementServer(options)` 里先写入这里，config 单元
 * 再在装配期读出来。写一次、读多次，装配完成后不再变化。
 */
export interface ManagementRuntimeState {
  readonly environment: RuntimeEnvironment
  readonly host: string
  readonly port: number
  /** 控制台静态产物根目录；`null` 表示桌面形态自己 `loadFile`。 */
  readonly webRoot: string | null
  /** 本次应用启动的管理 API 凭证；开发形态下不校验。 */
  readonly token: string | null
  /** 数据目录；给了才把凭证写成文件供同用户进程读取。 */
  readonly dataDir: string | null
}

const DEFAULT_STATE: ManagementRuntimeState = {
  environment: 'production',
  host: '127.0.0.1',
  port: 9301,
  webRoot: null,
  token: null,
  dataDir: null,
}

let current: ManagementRuntimeState = DEFAULT_STATE

export function setManagementRuntimeState(next: ManagementRuntimeState): void {
  current = next
}

export function getManagementRuntimeState(): ManagementRuntimeState {
  return current
}
