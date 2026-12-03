import { routeGroup } from '../define'
import { sendSuccess } from '../respond'
import { seedDevelopmentData } from '@server/database/development-seed'
import { getSecretStore } from '@server/infrastructure/secrets/secret-store'

/**
 * 开发环境专用接口。路径访问权限由 `plugins/management-auth.ts` 限制为 development，
 * 生产环境会直接返回 404，因此这里不需要额外判断环境。
 */
export const developmentRoutes = routeGroup()
  .post('/api/development/seed', handleSeedDevelopment)

async function handleSeedDevelopment() {
  const inserted = await seedDevelopmentData(getSecretStore(), { allowExisting: true })
  return sendSuccess({ inserted })
}
