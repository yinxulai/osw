import { SettingsSchema } from '@common/schemas'
import type { Settings } from '@common/schemas'
import { now } from '@common/utils'
import { getConfigDb, type Database } from './index'
import { settings } from './config-schema'

type SettingsChangeListener = (settings: Settings) => void
const settingsChangeListeners: SettingsChangeListener[] = []

export function onSettingsChanged(listener: SettingsChangeListener): () => void {
  settingsChangeListeners.push(listener)
  return () => {
    const idx = settingsChangeListeners.indexOf(listener)
    if (idx >= 0) settingsChangeListeners.splice(idx, 1)
  }
}

function notifySettingsChanged(newSettings: Settings): void {
  for (const listener of settingsChangeListeners) {
    try {
      listener(newSettings)
    } catch (err) {
      console.error('[store] settings change listener error', err)
    }
  }
}

export interface SettingsDefaults {
  listenHost: string
  listenPort: number
}

let settingsDefaults: SettingsDefaults = {
  listenHost: '127.0.0.1',
  listenPort: 9300,
}

/**
 * 配置当前运行环境的设置默认值。默认值只填补数据库中不存在的字段，
 * 已持久化的用户设置始终具有更高优先级。
 */
export function configureSettingsDefaults(defaults: SettingsDefaults): void {
  settingsDefaults = { ...defaults }
}

/** SettingsSchema 除 id/updatedTime 外的字段，即需要持久化的键 */
const SETTINGS_KEYS = Object.keys(SettingsSchema.shape).filter(
  key => key !== 'id' && key !== 'updatedTime',
)

function parseStoredValue(key: string, raw: string | undefined): unknown {
  if (raw === undefined) return undefined
  try {
    return JSON.parse(raw)
  } catch {
    console.warn(`[store] invalid stored JSON ignored key=${key}`)
    return undefined
  }
}

/** Store bound to an explicitly supplied config database handle. */
export function createSettingsStore(database: Database) {
  async function getSettings(): Promise<Settings> {
    const rows = database.select().from(settings).all()
    const stored = new Map(rows.map(row => [row.key, row.value]))
    const parsed: Record<string, unknown> = {}
    for (const key of SETTINGS_KEYS) {
      const value = parseStoredValue(key, stored.get(key))
      if (value !== undefined) parsed[key] = value
    }
    return SettingsSchema.parse({
      id: 'singleton',
      ...parsed,
      listenHost: parsed.listenHost ?? settingsDefaults.listenHost,
      listenPort: parsed.listenPort ?? settingsDefaults.listenPort,
      updatedTime: now(),
    })
  }

  async function updateSettings(
    updates: Partial<Omit<Settings, 'id' | 'updatedTime'>>,
  ): Promise<Settings> {
    for (const [key, value] of Object.entries(updates)) {
      if (value === undefined) continue
      database.insert(settings)
        .values({ key, value: JSON.stringify(value), valueType: typeof value, updatedTime: now() })
        .onConflictDoUpdate({
          target: settings.key,
          set: { value: JSON.stringify(value), valueType: typeof value, updatedTime: now() },
        })
        .run()
    }
    const result = await getSettings()
    notifySettingsChanged(result)
    return result
  }

  return { getSettings, updateSettings }
}

/** Standalone callers that do not participate in the management server. */
export type SettingsStore = ReturnType<typeof createSettingsStore>
let legacyDatabase: Database | null = null
let legacyStore: SettingsStore | null = null
function legacyBoundStore(): SettingsStore {
  const current = getConfigDb()
  if (current !== legacyDatabase || legacyStore === null) {
    legacyDatabase = current
    legacyStore = createSettingsStore(current)
  }
  return legacyStore
}

export function getSettings(): Promise<Settings> {
  return legacyBoundStore().getSettings()
}

export function updateSettings(updates: Partial<Omit<Settings, 'id' | 'updatedTime'>>): Promise<Settings> {
  return legacyBoundStore().updateSettings(updates)
}
