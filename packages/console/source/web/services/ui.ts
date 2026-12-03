/**
 * 本机界面偏好（侧边栏、诊断面板、引导标记）的 service 视图。
 */

import { defineService } from '@taicode/common-web/core'
import { preferences } from '../stores/preferences'

export const ui = defineService({
  name: 'ui',
  uses: [preferences],
  create: ({ stores }) => ({
    appUi: stores.preferences.appUi,
  }),
})
