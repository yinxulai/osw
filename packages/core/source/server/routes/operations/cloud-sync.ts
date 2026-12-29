import { CloudSyncConfigureRequestSchema } from '@common/cloud-sync'
import { cloudSyncService } from '../../services/cloud-sync'
import { routeGroup } from '../define'

export const cloudSyncRoutes = routeGroup([cloudSyncService] as const)
  .post('/api/cloud-sync/status', (_input, context) => (
    context.services.cloudSync.getCloudSyncStatus()
  ))
  .post('/api/cloud-sync/configure', CloudSyncConfigureRequestSchema, (input, context) => (
    context.services.cloudSync.configureCloudSync(input)
  ))
  .post('/api/cloud-sync/test', (_input, context) => (
    context.services.cloudSync.testCloudSync()
  ))
  .post('/api/cloud-sync/push', (_input, context) => (
    context.services.cloudSync.pushConfigSnapshot()
  ))
  .post('/api/cloud-sync/pull', (_input, context) => (
    context.services.cloudSync.pullConfigSnapshot()
  ))
