import { settingsService } from '../../services/settings'
import { routeGroup } from '../define'

export const storageRoutes = routeGroup([settingsService] as const)
  .post('/api/storage/usage', (_input, context) => ({
    dataBytes: context.services.settings.readDataStorageBytes(),
  }))
