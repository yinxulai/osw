import { routeGroup } from '../define'
import { sendSuccess } from '../respond'
import {
  ClientConfigApplyRequestSchema,
  ClientConfigFileRequestSchema,
  ClientConfigFillRequestSchema,
  ClientConfigOverviewRequestSchema,
  ClientConfigSaveRequestSchema,
  ClientConfigVersionRequestSchema,
  ClientConfigVersionRestoreRequestSchema,
} from '@common/client-config'
import {
  applyClientConfigDefaults,
  applyClientConfigOverrides,
  listClientConfigFileVersions,
  listClientConfigOverview,
  previewClientConfigOverrides,
  readClientConfigFile,
  readClientConfigVersion,
  restoreClientConfigVersion,
  saveClientConfigContent,
} from '@server/server/services/client-config'

/**
 * 客户端配置读写。
 *
 * 全部是 POST：这几个入口都会动用户的磁盘文件，而管理 API 的约定就是「只认 POST /api/*」
 * （见 `plugins/management-auth.ts`），顺带避开浏览器对 GET 的预取/CORS 简化请求。
 *
 * 路径与客户端 key 的合法性校验在 service 里（`resolveClientConfigTarget`）——
 * 注册表只有 core 与 console 共享，把「哪些文件可写」这件事放在路由层会让规则有两份。
 */
export const clientConfigRoutes = routeGroup()
  .post('/api/client-config/get', handleGetFile)
  .post('/api/client-config/overview', handleOverview)
  .post('/api/client-config/preview', handlePreview)
  .post('/api/client-config/apply', handleApply)
  .post('/api/client-config/fill', handleFill)
  .post('/api/client-config/save', handleSave)
  .post('/api/client-config/versions', handleListVersions)
  .post('/api/client-config/version/get', handleGetVersion)
  .post('/api/client-config/version/restore', handleRestoreVersion)

async function handleGetFile(body: unknown) {
  const { clientKey, filePath } = ClientConfigFileRequestSchema.parse(body)
  return sendSuccess(await readClientConfigFile(clientKey, filePath))
}

/** 列表页的一屏数据：每个客户端的状态、最近修改时间与版本数。 */
async function handleOverview(body: unknown) {
  ClientConfigOverviewRequestSchema.parse(body)
  return sendSuccess(await listClientConfigOverview())
}

/**
 * 一键生效。
 *
 * 带 `clientKey` 的是列表行内那颗按钮，不带的是页面右上角那颗——同一套默认值、
 * 同一条写入路径，返回的也是同一种结果，界面按客户端逐行汇报。
 */
async function handleFill(body: unknown) {
  const { clientKey } = ClientConfigFillRequestSchema.parse(body)
  return sendSuccess(await applyClientConfigDefaults(clientKey))
}

async function handleApply(body: unknown) {
  const { clientKey, filePath, model, smallModel } = ClientConfigApplyRequestSchema.parse(body)
  return sendSuccess(await applyClientConfigOverrides(clientKey, filePath, { model, smallModel }))
}

/**
 * 预览一次改写：同一个请求体、同一个规划，只是不落盘。
 *
 * 界面在用户改模型或换文件时调它，把返回的内容直接摆到下方文本里——「写入文件」那一颗按钮
 * 因此不必存在：看到的就是会写进去的，剩下要用户按的只有保存。
 */
async function handlePreview(body: unknown) {
  const { clientKey, filePath, model, smallModel } = ClientConfigApplyRequestSchema.parse(body)
  return sendSuccess(await previewClientConfigOverrides(clientKey, filePath, { model, smallModel }))
}

async function handleSave(body: unknown) {
  const { clientKey, filePath, content, note } = ClientConfigSaveRequestSchema.parse(body)
  return sendSuccess(await saveClientConfigContent(clientKey, filePath, content, note))
}

async function handleListVersions(body: unknown) {
  const { clientKey, filePath } = ClientConfigFileRequestSchema.parse(body)
  return sendSuccess(await listClientConfigFileVersions(clientKey, filePath))
}

async function handleGetVersion(body: unknown) {
  const { id } = ClientConfigVersionRequestSchema.parse(body)
  // 读不到就是 null，交给界面显示「这个版本已经不在了」：历史被清空是正常状态，不是错误。
  return sendSuccess(readClientConfigVersion(id))
}

async function handleRestoreVersion(body: unknown) {
  const { clientKey, filePath, id } = ClientConfigVersionRestoreRequestSchema.parse(body)
  return sendSuccess(await restoreClientConfigVersion(clientKey, filePath, id))
}
