import { routeGroup } from '../define'
import { sendSuccess } from '../respond'
import {
  configureCloudSync,
  getCloudSyncStatus,
  pullConfigSnapshot,
  pushConfigSnapshot,
  testCloudSync,
} from '@server/management/cloud-sync/service'

/**
 * 云同步路由。
 *
 * 全部是显式动作用的 `POST /api/cloud-sync/<action>`（与其余管理接口同一套约定）：
 * 这些动作里有联网操作，用 GET 会让代理与日志把它们记成「读」。
 */
export const cloudSyncRoutes = routeGroup()
  .post('/api/cloud-sync/status', handleStatus)
  .post('/api/cloud-sync/configure', handleConfigure)
  .post('/api/cloud-sync/test', handleTest)
  .post('/api/cloud-sync/push', handlePush)
  .post('/api/cloud-sync/pull', handlePull)

async function handleStatus() {
  return sendSuccess(await getCloudSyncStatus())
}

async function handleConfigure(body: unknown) {
  return sendSuccess(await configureCloudSync(body))
}

async function handleTest() {
  return sendSuccess(await testCloudSync())
}

async function handlePush() {
  return sendSuccess(await pushConfigSnapshot())
}

async function handlePull() {
  return sendSuccess(await pullConfigSnapshot())
}
