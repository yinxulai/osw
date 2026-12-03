import { mountWebApp } from '@taicode/common-web/core'
import { app } from './web/app'

const container = document.getElementById('root')
if (container === null) throw new Error('console root element #root is missing')

void mountWebApp(app, { container, env: {} })
  .then(mount => {
    if (!import.meta.hot) return

    import.meta.hot.accept('./web/app.ts', next => {
      const nextApp = next?.app as typeof app | undefined
      if (nextApp === undefined) return
      mount.update(nextApp).catch((cause: unknown) => {
        console.error('[console] hot update failed; keeping the current app', cause)
      })
    })

    import.meta.hot.dispose(() => { void mount.unmount() })
    import.meta.hot.accept()
  })
  .catch((cause: unknown) => {
    container.textContent = `Failed to start console: ${cause instanceof Error ? cause.message : String(cause)}`
    console.error(cause)
  })
