import { seedDevelopmentData } from '@server/database/development-seed'
import { secretsClient } from '../clients'
import { databaseStore } from '../stores/database'
import { defineService } from '../units'

/** Development-only fixture seeding, isolated behind an injected database and secret client. */
export const developmentService = defineService({
  name: 'development',
  uses: [databaseStore, secretsClient] as const,
  create: context => ({
    seed: () => seedDevelopmentData({
      config: context.stores.database.config,
      data: context.stores.database.data,
      secrets: context.clients.secrets,
    }, { allowExisting: true }),
  }),
})
