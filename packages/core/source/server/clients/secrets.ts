import { defineClient } from '../units'
import * as secretStore from '@server/infrastructure/secrets/secret-store'

/** 本机密钥库的按需访问器；模块加载时不解析当前宿主安装的密钥库。 */
export interface SecretsClient {
  get(reference: string): Promise<string | null>
  set(reference: string, value: string): Promise<void>
  delete(reference: string): Promise<void>
}

export function createSecretsClient(): SecretsClient {
  return {
    get: reference => secretStore.getSecretStore().get(reference),
    set: (reference, value) => secretStore.getSecretStore().set(reference, value),
    delete: reference => secretStore.getSecretStore().delete(reference),
  }
}

export const secretsClient = defineClient<'secrets', SecretsClient>({
  name: 'secrets',
  create: createSecretsClient,
})
