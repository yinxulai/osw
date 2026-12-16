import { defineConfigUnit as defineConfig } from '../units'
import { getManagementRuntimeState } from '../runtime-state'

/** 宿主写入的进程级运行参数，见 `../runtime-state.ts`。 */
export const runtimeConfig = defineConfig({
  name: 'runtime',
  create: () => getManagementRuntimeState(),
})
