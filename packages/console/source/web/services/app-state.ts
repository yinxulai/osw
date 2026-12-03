/**
 * 语言 / 主题偏好的 service 视图。
 *
 * `useAppearance` 仍是界面里的读写入口（它需要路由来同步地址栏）；service 提供的是
 * 组合根上的只读快照与偏好写入，供不依赖路由上下文的模块使用。
 */

import { defineService } from '@taicode/common-web/core'
import type { LanguagePreference } from '@common/i18n'
import type { ThemeMode } from '@/lib/theme-mode'
import { preferences } from '../stores/preferences'

export const appState = defineService({
  name: 'appState',
  uses: [preferences],
  create: ({ stores }) => ({
    language(): LanguagePreference {
      return stores.preferences.language.getState().preference
    },
    themeMode(): ThemeMode {
      return stores.preferences.appUi.getState().themeMode
    },
    onboardingComplete(): boolean {
      return stores.preferences.appUi.getState().onboardingComplete
    },
    setLanguage(language: LanguagePreference): void {
      stores.preferences.language.getState().setPreference(language)
    },
    setThemeMode(themeMode: ThemeMode): void {
      stores.preferences.appUi.getState().setThemeMode(themeMode)
    },
  }),
})
