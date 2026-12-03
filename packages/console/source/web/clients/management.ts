/**
 * 管理 API 客户端模块。
 *
 * 用 common-web 平台注入的 `fetch` 构造，请求契约（`/api/*` + `X-OSW-Token`）集中在
 * `api/client.ts`；页面与数据层可以直接 import 模块函数，也可以用 `useCore().services`
 * 取到这个实例。
 */

import { defineClient } from '@taicode/common-web/core'
import { createManagementClient } from '@/api/client'

export const managementClient = defineClient({
  name: 'management',
  create: ({ fetch }) => createManagementClient(fetch),
})
