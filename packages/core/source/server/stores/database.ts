import { defineStore } from '../units'
import { areDatabasesInitialized, getInitializedDatabases, readDataStorageBytes } from '@server/database'

/**
 * 已初始化的数据库句柄。
 *
 * 初始化与关闭都归 `ServerRuntime`：它先建实例锁、再 `initDatabases`，管理服务只是第二顺位
 * 的消费者。所以这里只取句柄，`dispose` 是空实现——在这里关库会让代理服务与后续重启
 * 拿到一对已关闭的连接。
 */
export const databaseStore = defineStore({
  name: 'database',
  create: () => {
    if (!areDatabasesInitialized()) {
      throw new Error('[database] databases must be initialized by ServerRuntime before the management server starts')
    }
    return { ...getInitializedDatabases(), readDataStorageBytes }
  },
})
