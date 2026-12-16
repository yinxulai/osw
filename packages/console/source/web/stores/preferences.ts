/**
 * 本机偏好 store 的装配入口。
 *
 * 真正的持久化实现仍是 `createPersistedStore`（`osw-ui` / `osw-language`），这里只把
 * 它们登记进 `defineWeb` 的 `stores` 槽位，让 service / client 能按组合根取用，避免
 * 页面各处 import 一个游离的 zustand hook。
 */

import { defineStore } from '@taicode/common-web/core'
import { useAppUiStore } from '@/store/app-ui-store'
import { useLanguageStore } from '@/i18n/store'

export const preferences = defineStore({
  name: 'preferences',
  create: () => ({
    appUi: useAppUiStore,
    language: useLanguageStore,
  }),
})
