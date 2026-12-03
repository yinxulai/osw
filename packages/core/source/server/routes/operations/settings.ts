import { routeGroup } from '../define'
import { sendSuccess } from '../respond'
import { SettingsSchema, withoutDefaults } from '@common/schemas'
import { getSettings, updateSettings } from '@server/server/services/settings'
import { validateOutboundProxyModeAndUrl } from '@server/infrastructure/network/outbound-proxy'
import { reportTelemetryEvent } from '@server/telemetry'

export const settingsRoutes = routeGroup()
  .post('/api/settings/get', handleGetSettings)
  .post('/api/settings/update', handleUpdateSettings)

async function handleGetSettings() {
  return sendSuccess(await getSettings())
}

/**
 * `withoutDefaults` 是这儿的关键，不是修饰：`SettingsSchema` 里近三十个字段都带 `.default()`，
 * 而 zod v4 的 `.partial()` 会在字段缺省时照旧套上默认值。少了这一道，界面保存**任何**一项
 * 设置都会把整份设置回写成默认值——用户改一下监听端口，抓正文、遥测、云同步全被静默重置。
 * 详见 `withoutDefaults` 的注释。
 */
const UpdateSettingsSchema = withoutDefaults(SettingsSchema).partial().omit({ id: true })
async function handleUpdateSettings(body: unknown) {
  const updates = UpdateSettingsSchema.parse(body)
  const current = await getSettings()
  if (updates.outboundProxyMode !== undefined || updates.outboundProxyUrl !== undefined) {
    validateOutboundProxyModeAndUrl(
      updates.outboundProxyMode ?? current.outboundProxyMode,
      updates.outboundProxyUrl ?? current.outboundProxyUrl,
    )
  }
  const updated = await updateSettings(updates)
  // 「切换生效模式」是一次产品行为，而这里是它唯一的写入口。**只有真的变了才发**：
  // 界面保存任何一项设置都会把整个设置对象回写一遍，按「收到这个字段」计数
  // 只会数出「保存过几次设置」（契约注释）。
  if (updates.routeMode !== undefined && updates.routeMode !== current.routeMode) {
    reportTelemetryEvent({ name: 'route_mode_changed', mode: updated.routeMode })
  }
  return sendSuccess(updated)
}
