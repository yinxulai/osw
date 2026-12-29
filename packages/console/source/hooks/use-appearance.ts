/**
 * 语言与主题的唯一状态源，外加「让地址栏始终如实写下它」的那一半。
 *
 * 只保留**一份**状态（持久化偏好），地址栏随时跟着它走。地址栏同时也是输入源：
 * `?lang=zh-CN&theme=dark` 会被如实采纳（`useUrlOverrides` 读它），只是不写回偏好。
 *
 * common-web 没有相对路径，导航一律用 `router.current()` 的显式路径 + 现有 search
 * 的合并结果。这也顺带保证了切语言 / 主题不会丢掉当前页自己的 search（`range`、`q`）。
 */

import { useCallback, useEffect, useState } from 'react'
import { useCore } from '@taicode/common-web/core'
import type { LanguagePreference } from '@common/i18n'
import { resolveLocale, type Locale } from '@common/i18n'
import { getSystemLocale, useLanguageStore } from '@/i18n/store'
import { useAppUiStore } from '@/store/app-ui-store'
import { useUrlOverrides } from '@/routing/url-overrides'
import type { Theme, ThemeMode } from '@/lib/theme-mode'

export interface ResolvedAppearance {
  /** 唯一状态源：持久化的语言偏好。 */
  language: LanguagePreference
  /** 唯一状态源：持久化的主题选择，含「跟随系统」。 */
  themeMode: ThemeMode
  /** 生效的主题模式（地址栏覆盖 > 偏好）。 */
  effectiveThemeMode: ThemeMode
  /** 推导出的生效值：地址栏 > 偏好 > 系统，只读。 */
  locale: Locale
  /** 屏幕上是亮是暗；「跟随系统」时由系统实时决定。 */
  theme: Theme
}

export interface Appearance extends ResolvedAppearance {
  setLanguage: (language: LanguagePreference) => void
  setThemeMode: (mode: ThemeMode) => void
  toggleTheme: () => void
}

interface SearchRouter {
  match(): { search: unknown } | undefined
}

function existingSearch(router: SearchRouter): Record<string, unknown> {
  const match = router.match()
  return match && typeof match.search === 'object' && match.search !== null
    ? match.search as Record<string, unknown>
    : {}
}

/**
 * 只读的那一半：偏好 + 地址栏覆盖 → 生效的语言与主题。
 *
 * 不需要改偏好、因而不需要路由的调用方走这里（托盘面板也是它）。
 */
export function useResolvedAppearance(): ResolvedAppearance {
  const { lang: urlLang, theme: urlTheme } = useUrlOverrides()

  const language = useLanguageStore(state => state.preference)
  const themeMode = useAppUiStore(state => state.themeMode)

  const locale = urlLang ?? resolveLocale(language, getSystemLocale())
  const systemTheme = useSystemTheme()

  const effectiveThemeMode: ThemeMode = urlTheme ?? themeMode
  const theme: Theme = effectiveThemeMode === 'system' ? systemTheme : effectiveThemeMode

  return { language, themeMode, effectiveThemeMode, locale, theme }
}

/** 语言与主题的读写入口（需要在 common-web 内核内调用）。 */
export function useAppearance(): Appearance {
  const { router } = useCore()
  const { language, themeMode, effectiveThemeMode, locale, theme } = useResolvedAppearance()
  const setLanguagePreference = useLanguageStore(state => state.setPreference)
  const setThemeModePreference = useAppUiStore(state => state.setThemeMode)

  const navigateWithSearch = useCallback((patch: Record<string, unknown>) => {
    const path = router.current()
    if (!path) return
    router.navigate(path, { search: { ...existingSearch(router), ...patch }, replace: true })
  }, [router])

  const setLanguage = useCallback((next: LanguagePreference) => {
    const resolved = resolveLocale(next, getSystemLocale())
    setLanguagePreference(next)
    navigateWithSearch({ lang: resolved })
  }, [navigateWithSearch, setLanguagePreference])

  const setThemeMode = useCallback((mode: ThemeMode) => {
    setThemeModePreference(mode)
    navigateWithSearch({ theme: mode })
  }, [navigateWithSearch, setThemeModePreference])

  const toggleTheme = useCallback(
    () => setThemeMode(theme === 'dark' ? 'light' : 'dark'),
    [theme, setThemeMode],
  )

  return { language, themeMode, effectiveThemeMode, locale, theme, setLanguage, setThemeMode, toggleTheme }
}

/**
 * 地址栏缺项时按偏好补上，已有的一项不碰。整棵树只挂一次（在 shell 里调用）。
 */
export function useAppearanceUrlSync(): void {
  const { router } = useCore()
  const { lang: urlLang, theme: urlTheme } = useUrlOverrides()
  const language = useLanguageStore(state => state.preference)
  const themeMode = useAppUiStore(state => state.themeMode)

  const locale = urlLang ?? resolveLocale(language, getSystemLocale())

  useEffect(() => {
    if (urlLang && urlTheme) return
    const path = router.current()
    if (!path) return
    router.navigate(path, {
      search: {
        ...existingSearch(router),
        ...(urlLang ? {} : { lang: locale }),
        ...(urlTheme ? {} : { theme: themeMode }),
      },
      replace: true,
    })
  }, [locale, themeMode, urlLang, urlTheme, router])
}

/** 系统当前是亮还是暗，并在系统切换时跟着更新。 */
export function useSystemTheme(): Theme {
  const [systemTheme, setSystemTheme] = useState<Theme>('light')

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const update = () => setSystemTheme(media.matches ? 'dark' : 'light')
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])

  return systemTheme
}
