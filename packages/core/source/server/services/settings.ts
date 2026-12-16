import type { Settings } from '@common/schemas'
import { createSettingsStore } from '@server/database/settings-store'
import { outboundClient, telemetryClient } from '../clients'
import { databaseStore } from '../stores/database'
import { defineService } from '../units'

/** Settings, storage usage, and settings-related provider validation. */
export const settingsService = defineService({
  name: 'settings',
  uses: [databaseStore, outboundClient, telemetryClient] as const,
  create: context => {
    const settings = createSettingsStore(context.stores.database.config)
    const outbound = context.clients.outbound
    const telemetry = context.clients.telemetry

    async function saveSettings(
      updates: Partial<Omit<Settings, 'id' | 'updatedTime'>>,
    ): Promise<Settings> {
      const current = await settings.getSettings()
      if (updates.outboundProxyMode !== undefined || updates.outboundProxyUrl !== undefined) {
        outbound.validateOutboundProxyModeAndUrl(
          updates.outboundProxyMode ?? current.outboundProxyMode,
          updates.outboundProxyUrl ?? current.outboundProxyUrl,
        )
      }
      const updated = await settings.updateSettings(updates)
      if (updates.routeMode !== undefined && updates.routeMode !== current.routeMode) {
        telemetry.report({ name: 'route_mode_changed', mode: updated.routeMode })
      }
      return updated
    }

    return {
      ...settings,
      saveSettings,
      readDataStorageBytes: () => context.stores.database.readDataStorageBytes(),
      validateOutboundProxyModeAndUrl: outbound.validateOutboundProxyModeAndUrl,
    }
  },
})
