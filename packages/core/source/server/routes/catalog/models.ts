import { z } from 'zod'
import { LogicalModelIdSchema } from '@common/schemas'
import { AppError } from '@server/errors'
import { catalogService } from '../../services/catalog'
import { routeGroup } from '../define'

const ListLogicalModelsSchema = z.object({ includeDeleted: z.boolean().optional() }).default({})
const GetLogicalModelSchema = z.object({ id: z.string() })
const CreateLogicalModelSchema = z.object({
  modelId: LogicalModelIdSchema,
  description: z.string().optional(),
  enabled: z.boolean().optional(),
})
const UpdateLogicalModelSchema = z.object({
  id: z.string(),
  modelId: LogicalModelIdSchema.optional(),
  description: z.string().optional(),
  enabled: z.boolean().optional(),
})
const DeleteLogicalModelSchema = z.object({ id: z.string() })
const ReorderLogicalModelsSchema = z.object({ ids: z.array(z.string().min(1)).min(1) })

export const modelRoutes = routeGroup([catalogService] as const)
  .post('/api/logical-model/list', ListLogicalModelsSchema, (input, context) => (
    context.services.catalog.listLogicalModels(input.includeDeleted ?? false)
  ))
  .post('/api/logical-model/get', GetLogicalModelSchema, async (input, context) => {
    const model = await context.services.catalog.getLogicalModel(input.id)
    if (!model) throw new AppError('NOT_FOUND', 404, 'Logical model not found')
    return model
  })
  .post('/api/logical-model/create', CreateLogicalModelSchema, (input, context) => (
    context.services.catalog.createLogicalModel({
      modelId: input.modelId,
      description: input.description ?? '',
      enabled: input.enabled ?? true,
    })
  ))
  .post('/api/logical-model/update', UpdateLogicalModelSchema, (input, context) => {
    const { id, ...updates } = input
    return context.services.catalog.updateLogicalModel(id, updates)
  })
  .post('/api/logical-model/reorder', ReorderLogicalModelsSchema, (input, context) => (
    context.services.catalog.reorderLogicalModels(input.ids)
  ))
  .post('/api/logical-model/delete', DeleteLogicalModelSchema, async (input, context) => {
    await context.services.catalog.deleteLogicalModel(input.id)
    return { id: input.id }
  })
