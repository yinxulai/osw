import type { ServerResponse } from 'node:http'
import { attachTaskStream } from '@server/management/infrastructure/task-stream'
import { taskQueue } from '@server/management/tasks'
import { defineService } from '../units'

/** Management facade over the process-wide task queue. */
export const tasksService = defineService({
  name: 'tasks',
  create: () => ({
    enqueue: taskQueue.enqueue.bind(taskQueue),
    snapshot: taskQueue.snapshot.bind(taskQueue),
    cancel: taskQueue.cancel.bind(taskQueue),
    cancelKind: taskQueue.cancelKind.bind(taskQueue),
    clear: taskQueue.clear.bind(taskQueue),
    async stream(response: ServerResponse): Promise<void> {
      const detach = attachTaskStream(response)
      await new Promise<void>(resolve => {
        response.once('close', resolve)
      })
      detach()
    },
  }),
})
