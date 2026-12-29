import { SettingsSchema, withoutDefaults } from '@common/schemas'
import { settingsService } from '../../services/settings'
import { routeGroup } from '../define'

const UpdateSettingsSchema = withoutDefaults(SettingsSchema).partial().omit({ id: true })

export const settingsRoutes = routeGroup([settingsService] as const)
  .post('/api/settings/get', async (_input, context) => (
    context.services.settings.getSettings()
  ))
  .post('/api/settings/update', UpdateSettingsSchema, (input, context) => (
    context.services.settings.saveSettings(input)
  ))
