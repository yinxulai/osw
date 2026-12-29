import { defineConfigUnit as defineConfig } from '../units'

/**
 * `server` 是框架约定键：内置 cookie 插件在请求期惰性读取 `domain`。
 *
 * 管理端口没有账号体系，也没有登录 cookie；这里的值只保证插件拿到一个完整对象，
 * 不参与管理鉴权（鉴权见 `plugins/management-auth.ts`）。
 */
export const serverConfig = defineConfig({
  name: 'server',
  create: () => ({
    cookieNames: ['token'],
    serverUrl: '',
    domain: undefined as string | undefined,
  }),
})
