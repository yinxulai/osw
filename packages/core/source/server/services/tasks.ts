import { defineService } from '@taicode/common-server'
import { taskQueue } from '@server/management/tasks'
import { databaseStore } from '../stores/database'

/** 通用任务队列（进程内台账）。 */
export const tasksService = defineService({
  name: 'tasks',
  uses: [databaseStore] as const,
  create: () => ({ taskQueue }),
})

export { taskQueue }
