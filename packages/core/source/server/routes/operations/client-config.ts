import {
  ClientConfigApplyRequestSchema,
  ClientConfigFileRequestSchema,
  ClientConfigFillRequestSchema,
  ClientConfigOverviewRequestSchema,
  ClientConfigSaveRequestSchema,
  ClientConfigVersionRequestSchema,
  ClientConfigVersionRestoreRequestSchema,
} from '@common/client-config'
import { clientConfigService } from '../../services/client-config'
import { routeGroup } from '../define'

export const clientConfigRoutes = routeGroup([clientConfigService] as const)
  .post('/api/client-config/get', ClientConfigFileRequestSchema, (input, context) => (
    context.services.clientConfig.readClientConfigFile(input.clientKey, input.filePath)
  ))
  .post('/api/client-config/overview', ClientConfigOverviewRequestSchema, (_input, context) => (
    context.services.clientConfig.listClientConfigOverview()
  ))
  .post('/api/client-config/preview', ClientConfigApplyRequestSchema, (input, context) => (
    context.services.clientConfig.previewClientConfigOverrides(
      input.clientKey,
      input.filePath,
      { model: input.model, smallModel: input.smallModel },
    )
  ))
  .post('/api/client-config/apply', ClientConfigApplyRequestSchema, (input, context) => (
    context.services.clientConfig.applyClientConfigOverrides(
      input.clientKey,
      input.filePath,
      { model: input.model, smallModel: input.smallModel },
    )
  ))
  .post('/api/client-config/fill', ClientConfigFillRequestSchema, (input, context) => (
    context.services.clientConfig.applyClientConfigDefaults(input.clientKey)
  ))
  .post('/api/client-config/save', ClientConfigSaveRequestSchema, (input, context) => (
    context.services.clientConfig.saveClientConfigContent(
      input.clientKey,
      input.filePath,
      input.content,
      input.note,
    )
  ))
  .post('/api/client-config/versions', ClientConfigFileRequestSchema, (input, context) => (
    context.services.clientConfig.listClientConfigFileVersions(input.clientKey, input.filePath)
  ))
  .post('/api/client-config/version/get', ClientConfigVersionRequestSchema, (input, context) => (
    context.services.clientConfig.readClientConfigVersion(input.id)
  ))
  .post('/api/client-config/version/restore', ClientConfigVersionRestoreRequestSchema, (input, context) => (
    context.services.clientConfig.restoreClientConfigVersion(
      input.clientKey,
      input.filePath,
      input.id,
    )
  ))
