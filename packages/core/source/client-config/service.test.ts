import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parse } from 'yaml'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AGENT_CLIENT_DEFINITIONS, AGENT_CLIENT_DEFINITION_BY_KEY, LOCAL_PROVIDER_ID, LOCAL_PROVIDER_NAME, resolveLocalProviderIdentity } from '@common/clients'
import { BUILT_IN_DEFAULT_LOGICAL_MODEL_ID, BUILT_IN_DEFAULT_LOGICAL_MODEL_DESCRIPTION } from '@common/schemas'
import type { AppError } from '../errors'
import { closeDatabases, getConfigDb, initDatabases } from '../database'
import { createClientConfigVersionStore, hashClientConfigContent } from '../database/client-config-version-store'
import { createLogicalModel, createLogicalModelStore, getLogicalModelByModelId, updateLogicalModel } from '../database/logical-model-store'
import { createSettingsStore, updateSettings } from '../database/settings-store'
import { configureClientConfigEnvironment, resetClientConfigEnvironment } from './environment'
import {
  createClientConfigService,
  type ClientApplyOverrides,
  resolveClientConfigTarget,
} from './service'
import { declaredPathForPlatform } from './paths'

/**
 * 客户端配置文件服务。
 *
 * 所有路径都通过 `homedir()` 展开，所以这里把它换成每个用例自己的临时目录——测试**不能**
 * 碰用户真实的 `~/.claude`。断言分三类：读到什么（回读的值）、写到什么（落盘的结果）、
 * 以及**拒绝什么**（越界路径 / 不支持自动填充的客户端 / 坏 URL）。
 */

const mocks = vi.hoisted(() => ({ home: '' }))

vi.mock('node:os', async importOriginal => {
  const actual = await importOriginal<typeof import('node:os')>()
  return { ...actual, homedir: () => mocks.home }
})

const CLAUDE = 'claude-code'
const CLAUDE_FILE = '~/.claude/settings.json'
const CODEX_FILE = '~/.codex/config.toml'
const CODEX_AUTH_FILE = '~/.codex/auth.json'
const CODEX_CATALOG_FILE = '~/.codex/model-catalog.json'
const OPENCODE_FILE = '~/.config/opencode/opencode.json'
const PI_SETTINGS_FILE = '~/.pi/agent/settings.json'
const PI_MODELS_FILE = '~/.pi/agent/models.json'
const DSH_FILE = 'deepseek-harness'
const DSH_SETTINGS_FILE = '~/.dsh/settings.yaml'
const DSH_CONFIG_FILE = '~/.dsh/config.yaml'
const VSCODE = 'vscode'
/**
 * 身份是注册表里的 `files[].path`（VS Code 写的是 macOS 那一份），**不是**当前平台展开后的落点：
 * 调用方给的永远是前者，落点由服务端按平台展开（`declaredPathForPlatform`）。若这里按当前平台推导身份，
 * 就只有 macOS 对得上——CI 的 ubuntu 会因路径与注册表不符被拒（`CLIENT_CONFIG_PATH_NOT_ALLOWED`）。
 */
const VSCODE_FILE = AGENT_CLIENT_DEFINITION_BY_KEY[VSCODE]!.files[0]!.path
/** 按当前平台展开后的真实落点，仅用于测试自己读写磁盘；服务端写入的就是这个路径。 */
const VSCODE_RESOLVED_FILE = declaredPathForPlatform(AGENT_CLIENT_DEFINITION_BY_KEY[VSCODE]!.files[0]!, process.platform)

/**
 * 注册表里声明了「目录可被环境变量改道」的变量名。文件级 `envVar`（OpenCode 的 XDG、
 * DeepSeek Harness 的 `DSH_HOME`）和平台路径自己的 `envVar`（VS Code 的
 * `XDG_CONFIG_HOME` / `APPDATA`）都算。
 *
 * 这些变量在 CI 上是**预设好的**——GitHub Actions 的 ubuntu runner 就带着 `XDG_CONFIG_HOME`——
 * 于是 `resolveClientConfigPath` 会把文件指到临时主目录之外：写入落到真实用户目录里，
 * 用例自己的 `fullPath()` 却还在临时目录里找，于是报「文件不存在」；更糟的是那份残留会跨用例
 * 存活，下一个用例读到上一个用例写下的值，算出「无需改动」。本机没配这些变量时一切正常，
 * 所以这是一个只在 CI 上复现的失败。
 *
 * 从注册表推导而不是手抄变量名：以后新增带 `envVar` 的客户端会自动被覆盖。
 */
const ENV_OVERRIDE_NAMES = [
  ...new Set(
    AGENT_CLIENT_DEFINITIONS.flatMap(client =>
      client.files.flatMap(file => [
        ...(file.envVar ? [file.envVar.name] : []),
        ...Object.values(file.platformPaths ?? {}).flatMap(entry =>
          typeof entry !== 'string' && entry.envVar ? [entry.envVar.name] : [],
        ),
      ]),
    ),
  ),
]

let temporaryDirectory: string
let service: ReturnType<typeof createClientConfigService>

const readClientConfigFile = (clientKey: string, filePath: string) =>
  service.readClientConfigFile(clientKey, filePath)
const listClientConfigOverview = () =>
  service.listClientConfigOverview()
const previewClientConfigOverrides = (clientKey: string, filePath: string, overrides: ClientApplyOverrides) =>
  service.previewClientConfigOverrides(clientKey, filePath, overrides)
const applyClientConfigOverrides = (clientKey: string, filePath: string, overrides: ClientApplyOverrides) =>
  service.applyClientConfigOverrides(clientKey, filePath, overrides)
const applyClientConfigDefaults = (clientKey?: string) =>
  service.applyClientConfigDefaults(clientKey)
const saveClientConfigContent = (clientKey: string, filePath: string, content: string, note?: string) =>
  service.saveClientConfigContent(clientKey, filePath, content, note)
const listClientConfigFileVersions = (clientKey: string, filePath: string) =>
  service.listClientConfigFileVersions(clientKey, filePath)
const readClientConfigVersion = (id: string) =>
  service.readClientConfigVersion(id)
const restoreClientConfigVersion = (clientKey: string, filePath: string, versionId: string) =>
  service.restoreClientConfigVersion(clientKey, filePath, versionId)

function fullPath(declaredPath: string): string {
  return path.join(mocks.home, declaredPath.replace(/^~\//, ''))
}

function writeFile(declaredPath: string, content: string): void {
  const target = fullPath(declaredPath)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, content, 'utf8')
}

function readFile(declaredPath: string): string {
  return fs.readFileSync(fullPath(declaredPath), 'utf8')
}

/**
 * 把绝对路径翻回用例用的 `~/` 声明式写法。
 *
 * 分隔符必须从 `path.relative` 的结果里归一，不能假设是正斜杠——生产拼出来的是**真实文件系统
 * 路径**（Windows 上是 `\`），而 `fullPath()` 只认 `~/` 开头。写死正斜杠会让 Windows 上
 * `replace` 落空，得到一个原封不动的绝对路径，再被 `fullPath()` 拼一次主目录。
 */
/** 同步入口抛错时，把 `AppError` 的 code 取出来；这条路径本身不该走到返回值。 */
function syncErrorCode(run: () => unknown): string {
  try {
    run()
  } catch (error) {
    return (error as AppError).code
  }
  return 'NO_ERROR'
}

/**
 * 调用方唯一能决定的事：模型名。
 *
 * 地址与密钥不在入参里——它们由服务端按本机监听设置（这里默认是 `127.0.0.1:9300`）
 * 与固定样例密钥自己填。客户端要指向的就是本机服务本身，没有第二种正确答案。
 */
const MODEL = { model: 'osw-model' }

const CLAUDE_CATALOG_OPTIONS = [
  { model: 'fast', label: 'OSW/fast', description: 'Fast queue' },
  { model: 'fallback', label: 'OSW/fallback', description: 'Routed through One Switch' },
]

/** 用一组确定的逻辑模型验证目录生成：停用默认项，保留两个启用项与一个停用项。 */
async function seedModelCatalog(): Promise<void> {
  const builtIn = await getLogicalModelByModelId(BUILT_IN_DEFAULT_LOGICAL_MODEL_ID)
  if (!builtIn) throw new Error('built-in default logical model is missing')
  await updateLogicalModel(builtIn.id, { enabled: false })
  await createLogicalModel({ modelId: 'fast', description: 'Fast queue', enabled: true })
  await createLogicalModel({ modelId: 'paused', description: 'Paused queue', enabled: false })
  await createLogicalModel({ modelId: 'fallback', description: '   ', enabled: true })
}

beforeEach(async () => {
  // 主目录说了算：把改道变量清空，写入才会落在本用例的临时目录里（见 `ENV_OVERRIDE_NAMES`）。
  for (const name of ENV_OVERRIDE_NAMES) vi.stubEnv(name, '')
  // 环境身份是模块级状态（见 `environment.ts`），会跨用例留存：默认还原成正式，免得某条
  // 「开发环境」用例把它留给后面的用例，让断言按另一套名字去校验。
  resetClientConfigEnvironment()
  temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'osw-client-config-'))
  mocks.home = temporaryDirectory
  await initDatabases(temporaryDirectory)
  const database = getConfigDb()
  service = createClientConfigService({
    versions: createClientConfigVersionStore(database),
    logicalModels: createLogicalModelStore(database),
    settings: createSettingsStore(database),
  })
})

afterEach(async () => {
  await closeDatabases()
  fs.rmSync(temporaryDirectory, { recursive: true, force: true })
  mocks.home = ''
  resetClientConfigEnvironment()
  vi.unstubAllEnvs()
})

describe('resolveClientConfigTarget', () => {
  it('expands a declared pair under the current home directory', () => {
    expect(resolveClientConfigTarget(CLAUDE, CLAUDE_FILE)).toMatchObject({
      clientKey: CLAUDE,
      filePath: CLAUDE_FILE,
      resolvedPath: fullPath(CLAUDE_FILE),
    })
  })

  it('refuses a file the client never declared', () => {
    expect(syncErrorCode(() => resolveClientConfigTarget(CLAUDE, '~/.ssh/id_rsa'))).toBe('CLIENT_CONFIG_PATH_NOT_ALLOWED')
    expect(syncErrorCode(() => resolveClientConfigTarget('nope', CLAUDE_FILE))).toBe('CLIENT_CONFIG_PATH_NOT_ALLOWED')
  })

  it('identifies a multi-platform file by its declared path and expands it for the current platform', () => {
    // 注册表里声明的路径（VS Code 是 macOS 那一份）才是身份，按平台展开只影响 `resolvedPath`。
    // 曾经的 bug：身份也跟着平台走，于是只有 macOS 对得上，CI 的 ubuntu 被拒。
    const declared = AGENT_CLIENT_DEFINITION_BY_KEY[VSCODE]!.files[0]!
    const target = resolveClientConfigTarget(VSCODE, declared.path)

    expect(target.filePath).toBe(declared.path)
    expect(target.resolvedPath).toBe(fullPath(declaredPathForPlatform(declared, process.platform)))
  })
})

describe('readClientConfigFile', () => {
  it('reports a missing file without failing', async () => {
    const state = await readClientConfigFile(CLAUDE, CLAUDE_FILE)

    expect(state).toMatchObject({
      clientKey: CLAUDE,
      filePath: CLAUDE_FILE,
      format: 'json',
      exists: false,
      content: '',
      sizeBytes: 0,
      modifiedTime: null,
      autoFill: 'ready',
      detected: {},
    })
    expect(state.contentHash).toBe(hashClientConfigContent(''))
  })

  it('reads back and sizes an existing file', async () => {
    writeFile(CLAUDE_FILE, '{"a":"中"}')

    const state = await readClientConfigFile(CLAUDE, CLAUDE_FILE)

    expect(state.exists).toBe(true)
    // 中文按 UTF-8 的字节数算，不是字符数。
    expect(state.sizeBytes).toBe(Buffer.byteLength('{"a":"中"}', 'utf8'))
    expect(state.modifiedTime).toBeGreaterThan(0)
  })

  it('detects the scalar values the interface can show in an input', async () => {
    writeFile(
      CLAUDE_FILE,
      JSON.stringify({
        model: 'opus',
        env: { ANTHROPIC_BASE_URL: 'https://api.anthropic.com', ANTHROPIC_AUTH_TOKEN: 'sk-x', ANTHROPIC_MODEL: 'm' },
        permissions: { allow: ['Read'] },
      }),
    )

    const state = await readClientConfigFile(CLAUDE, CLAUDE_FILE)

    expect(state.autoFill).toBe('ready')
    // 对象（`permissions`）没有对应的输入框，回读出来也只是噪音。
    expect(state.detected).toEqual({
      model: 'opus',
      baseUrl: 'https://api.anthropic.com',
      authToken: 'sk-x',
      mainModel: 'm',
    })
  })

  it('reports only the fields that live in the requested file', async () => {
    writeFile(CODEX_AUTH_FILE, JSON.stringify({ tokens: { access_token: 'x' } }))

    const state = await readClientConfigFile('codex', CODEX_AUTH_FILE)

    // `model`、`provider` 都在 config.toml 上；凭证文件本身没有一个可改写的设置项。
    expect(state.detected).toEqual({})
    expect(state.autoFill).toBe('ready')
  })

  it('reports an unparsable file instead of throwing', async () => {
    writeFile(CLAUDE_FILE, '{"model":')

    const state = await readClientConfigFile(CLAUDE, CLAUDE_FILE)

    expect(state.autoFill).toBe('unparsable')
    expect(state.detected).toEqual({})
    // 内容照旧回给界面：用户要靠它手动修好自己写坏的文件。
    expect(state.content).toBe('{"model":')
  })

  it('refuses a disallowed path', async () => {
    await expect(readClientConfigFile(CLAUDE, '~/.ssh/id_rsa')).rejects.toMatchObject({ code: 'CLIENT_CONFIG_PATH_NOT_ALLOWED' })
  })

  it('surfaces a read error that is not simply a missing file', async () => {
    // 只有 `ENOENT` 是「还没建」；这里目录占着这个路径，读它得到的是 EISDIR。
    // 把它当成空文件会把「读不了」静悄悄地说成「没有」，界面会给用户一个错的下一步。
    fs.mkdirSync(fullPath(CLAUDE_FILE), { recursive: true })

    await expect(readClientConfigFile(CLAUDE, CLAUDE_FILE)).rejects.toMatchObject({ code: 'EISDIR' })
  })
})

describe('saveClientConfigContent', () => {
  it('writes the file and reports that nothing was backed up yet', async () => {
    const result = await saveClientConfigContent(CLAUDE, CLAUDE_FILE, '{"a":1}')

    // 之前没有文件，「备份」这件事无从发生（空内容不是版本）。
    expect(result.backedUp).toBeNull()
    expect(readFile(CLAUDE_FILE)).toBe('{"a":1}')
    expect(result.state).toMatchObject({ exists: true, content: '{"a":1}' })
  })

  it('backs up the previous content before overwriting it', async () => {
    await saveClientConfigContent(CLAUDE, CLAUDE_FILE, '{"a":1}')
    const result = await saveClientConfigContent(CLAUDE, CLAUDE_FILE, '{"a":2}', '改成 2')

    expect(result.backedUp).toMatchObject({ contentHash: hashClientConfigContent('{"a":1}'), preview: '{"a":1}', origin: 'manual', note: '改成 2' })
    expect(readFile(CLAUDE_FILE)).toBe('{"a":2}')

    const versions = await listClientConfigFileVersions(CLAUDE, CLAUDE_FILE)
    expect(versions.map(version => version.preview)).toEqual(['{"a":1}'])
    // 摘要要交代「回退到这一版会让哪个值变成什么」：当前是 2，这一版是 1。
    expect(versions[0]!.diff).toEqual([{ before: 'a: 2', after: 'a: 1' }])
  })

  it('does not grow the history when the same content is committed again', async () => {
    await saveClientConfigContent(CLAUDE, CLAUDE_FILE, '{"a":1}')
    // 第一次：把改动前（空文件）视为无可备份，登记下当前的 '{"a":1}'。
    const first = await saveClientConfigContent(CLAUDE, CLAUDE_FILE, '{"a":1}')
    const again = await saveClientConfigContent(CLAUDE, CLAUDE_FILE, '{"a":1}')

    expect(first.backedUp).toMatchObject({ preview: '{"a":1}' })
    // 同一份内容只存一次：反复点提交，历史里也只有一条。
    expect(again.backedUp).toBeNull()
    expect(await listClientConfigFileVersions(CLAUDE, CLAUDE_FILE)).toHaveLength(1)
  })

  it('reports a write the filesystem refused instead of pretending it worked', async () => {
    // 备份已经登记、临时文件却写不下去：这个错误必须抛出来。
    // 吞掉它会让界面显示「已保存」而磁盘上什么也没变。
    //
    // 制造失败的手法必须两端一致：旧写法 `chmod 0o500` 只对 POSIX 生效，Windows 上目录只读**不拦**
    // 写入，于是这条用例会静默变成「写入成功」——看着是绿的，其实什么也没验证。
    // 改成让临时路径先被一个**目录**占住：`writeFile` 在两端都会拒绝（EISDIR / EPERM）。
    // 若哪天生产改了临时文件命名，占位失效、断言从 rejects 变成 resolve，用例会立刻报红而不是假绿。
    const target = fullPath(CLAUDE_FILE)
    fs.mkdirSync(path.join(path.dirname(target), `.${path.basename(target)}.osw-tmp`), { recursive: true })

    await expect(saveClientConfigContent(CLAUDE, CLAUDE_FILE, '{"a":1}')).rejects.toMatchObject({
      code: 'CLIENT_CONFIG_WRITE_FAILED',
      statusCode: 500,
    })
    expect(fs.existsSync(target)).toBe(false)
  })
})

describe('applyClientConfigOverrides', () => {
  it('points a fresh claude-code config at the local service', async () => {
    const result = await applyClientConfigOverrides(CLAUDE, CLAUDE_FILE, MODEL)

    expect(JSON.parse(readFile(CLAUDE_FILE))).toEqual({
      model: 'osw-model',
      env: {
        ANTHROPIC_BASE_URL: 'http://127.0.0.1:9300',
        ANTHROPIC_AUTH_TOKEN: 'sk-osw',
        ANTHROPIC_MODEL: 'osw-model',
        // 没填小模型就回落主模型：空串会被客户端当成「没有模型」。
        ANTHROPIC_SMALL_FAST_MODEL: 'osw-model',
        ANTHROPIC_DEFAULT_OPUS_MODEL: 'osw-model',
        ANTHROPIC_DEFAULT_OPUS_MODEL_NAME: 'osw-model',
        ANTHROPIC_DEFAULT_SONNET_MODEL: 'osw-model',
        ANTHROPIC_DEFAULT_SONNET_MODEL_NAME: 'osw-model',
        ANTHROPIC_DEFAULT_HAIKU_MODEL: 'osw-model',
        ANTHROPIC_DEFAULT_HAIKU_MODEL_NAME: 'osw-model',
        ANTHROPIC_DEFAULT_FABLE_MODEL: 'osw-model',
        ANTHROPIC_DEFAULT_FABLE_MODEL_NAME: 'osw-model',
        // 子代理也走本地：漏一个就会有一部分请求绕回去找真实上游。
        CLAUDE_CODE_SUBAGENT_MODEL: 'osw-model',
      },
      modelPicker: {
        options: [
          {
            model: BUILT_IN_DEFAULT_LOGICAL_MODEL_ID,
            label: `OSW/${BUILT_IN_DEFAULT_LOGICAL_MODEL_ID}`,
            description: BUILT_IN_DEFAULT_LOGICAL_MODEL_DESCRIPTION,
          },
        ],
      },
    })
    expect(result.state.autoFill).toBe('ready')
    expect(result.changes).toHaveLength(15)
    expect(result.changes[0]).toEqual({ path: 'model', before: null, after: 'osw-model' })
  })

  it('keeps a separate small model when one is given', async () => {
    await applyClientConfigOverrides(CLAUDE, CLAUDE_FILE, { ...MODEL, smallModel: 'osw-small' })

    expect(JSON.parse(readFile(CLAUDE_FILE)).env.ANTHROPIC_SMALL_FAST_MODEL).toBe('osw-small')
  })

  it('rewrites the model labels alongside the aliases', async () => {
    // 用户文件里往往已经有一组 `*_MODEL_NAME`（有些工具/教程会写）。它们是 `/model` 选择器里的
    // 展示名，如果只改别名不改它，用户切了模型却看到选择器还显示老模型，会以为切换没生效。
    writeFile(CLAUDE_FILE, JSON.stringify({
      env: {
        ANTHROPIC_DEFAULT_OPUS_MODEL: 'default',
        ANTHROPIC_DEFAULT_OPUS_MODEL_NAME: 'anthropic/claude-4.8-opus',
      },
    }))

    const result = await applyClientConfigOverrides(CLAUDE, CLAUDE_FILE, MODEL)
    const env = JSON.parse(readFile(CLAUDE_FILE)).env

    expect(env.ANTHROPIC_DEFAULT_OPUS_MODEL).toBe('osw-model')
    expect(env.ANTHROPIC_DEFAULT_OPUS_MODEL_NAME).toBe('osw-model')
    expect(result.changes).toContainEqual({ path: 'env.ANTHROPIC_DEFAULT_OPUS_MODEL_NAME', before: 'anthropic/claude-4.8-opus', after: 'osw-model' })
  })

  it('reports what each key looked like before', async () => {
    writeFile(CLAUDE_FILE, JSON.stringify({ model: 'opus', permissions: { allow: ['Read'] } }))

    const result = await applyClientConfigOverrides(CLAUDE, CLAUDE_FILE, MODEL)

    expect(result.backedUp).not.toBeNull()
    expect(result.changes).toContainEqual({ path: 'model', before: 'opus', after: 'osw-model' })
    // 地址不受调用方影响：它总是本机服务当前的监听地址。
    expect(result.changes).toContainEqual({ path: 'env.ANTHROPIC_BASE_URL', before: null, after: 'http://127.0.0.1:9300' })
    // 别人的键一个不动。
    expect(JSON.parse(readFile(CLAUDE_FILE)).permissions).toEqual({ allow: ['Read'] })
  })

  it('writes a codex provider table next to the existing one', async () => {
    writeFile(
      CODEX_FILE,
      ['model = "gpt-5"', 'model_provider = "openai"', 'model_reasoning_effort = "high"', '', '[model_providers.openai]', 'name = "OpenAI"', 'base_url = "https://api.openai.com/v1"', ''].join('\n'),
    )

    const result = await applyClientConfigOverrides('codex', CODEX_FILE, MODEL)
    const content = readFile(CODEX_FILE)

    expect(content).toContain('model = "osw-model"')
    expect(content).toContain(`model_provider = "${LOCAL_PROVIDER_ID}"`)
    expect(content).toContain('[model_providers.openai]')
    expect(content).toContain(`[model_providers.${LOCAL_PROVIDER_ID}]\nname = "${LOCAL_PROVIDER_NAME}"\nbase_url = "http://127.0.0.1:9300"\nwire_api = "responses"`)
    // 推理档位是用户自己的取舍，配方里显式放过了。
    expect(content).toContain('model_reasoning_effort = "high"')
    expect(result.changes).toContainEqual({ path: `model_providers.${LOCAL_PROVIDER_ID}`, before: null, after: expect.any(String) })
  })

  it('leaves a file that carries none of the fillable fields alone', async () => {
    // codex 的凭证文件也声明在这个客户端上，但 `model`、`provider` 都落在 config.toml：
    // 逐文件写入到这儿不该凭空造出一张 provider 表，也不该写任何别的键。
    writeFile(CODEX_AUTH_FILE, JSON.stringify({ tokens: { access_token: 'x' } }))

    const result = await applyClientConfigOverrides('codex', CODEX_AUTH_FILE, MODEL)

    expect(result.changes).toEqual([])
    expect(result.backedUp).toBeNull()
    expect(JSON.parse(readFile(CODEX_AUTH_FILE))).toEqual({ tokens: { access_token: 'x' } })
    expect(fs.existsSync(fullPath(CODEX_CATALOG_FILE))).toBe(false)
  })

  it('writes a cross-file client without losing the model the user already picked', async () => {
    // Pi 的模型名在 settings.json、provider 表项在 models.json：两份文件各写各的那一半。
    // 回读模型名必须在客户端的**全部文件**里找，否则写 models.json 那一次会把用户在
    // settings.json 里选好的模型悄悄换回兜底值。
    writeFile(PI_SETTINGS_FILE, JSON.stringify({ defaultModel: 'my-model' }))

    await applyClientConfigDefaults('pi')

    // provider 表项写进 models.json：baseUrl 带 `/v1`、models 是数组。
    expect(JSON.parse(readFile(PI_MODELS_FILE))).toEqual({
      providers: {
        [LOCAL_PROVIDER_ID]: {
          name: LOCAL_PROVIDER_NAME,
          baseUrl: 'http://127.0.0.1:9300/v1',
          api: 'openai-completions',
          apiKey: 'sk-osw',
          models: [{ id: 'my-model', name: 'my-model' }],
        },
      },
    })

    // settings.json 指到本地 provider，且保住了用户自己填的模型名。
    const settings = JSON.parse(readFile(PI_SETTINGS_FILE)) as Record<string, unknown>
    expect(settings.defaultProvider).toBe(LOCAL_PROVIDER_ID)
    expect(settings.defaultModel).toBe('my-model')
  })

  it('spells the opencode model with its provider prefix', async () => {
    await applyClientConfigOverrides('opencode', OPENCODE_FILE, { ...MODEL, smallModel: 'osw-small' })
    expect(JSON.parse(readFile(OPENCODE_FILE))).toEqual({
      model: `${LOCAL_PROVIDER_ID}/osw-model`,
      small_model: `${LOCAL_PROVIDER_ID}/osw-small`,
      provider: {
        [LOCAL_PROVIDER_ID]: {
          npm: '@ai-sdk/openai-compatible',
          name: LOCAL_PROVIDER_NAME,
          options: { baseURL: 'http://127.0.0.1:9300', apiKey: 'sk-osw' },
          models: { 'osw-model': {} },
        },
      },
    })
  })

  it('refuses when the local service address is not usable', async () => {
    // 地址读不出来时宁可不写：一个拼不出来的地址会在客户端里变成一个语焉不详的报错。
    await updateSettings({ listenHost: '' })

    await expect(applyClientConfigOverrides(CLAUDE, CLAUDE_FILE, MODEL)).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    })
    expect(fs.existsSync(fullPath(CLAUDE_FILE))).toBe(false)
  })

  it('writes a vscode BYOK provider as one entry of the model list', async () => {
    const result = await applyClientConfigOverrides(VSCODE, VSCODE_FILE, MODEL)

    expect(result.state.autoFill).toBe('ready')
    expect(JSON.parse(readFile(VSCODE_RESOLVED_FILE))).toEqual([
      {
        name: LOCAL_PROVIDER_NAME,
        vendor: 'customendpoint',
        apiKey: 'sk-osw',
        apiType: 'chat-completions',
        models: [
          {
            id: 'osw-model',
            name: 'osw-model',
            url: 'http://127.0.0.1:9300/v1/chat/completions',
            toolCalling: true,
            vision: true,
            maxInputTokens: 128000,
            maxOutputTokens: 16000,
          },
        ],
      },
    ])
  })
  it('rewrites only the local provider entry and leaves the user other providers alone', async () => {
    writeFile(
      VSCODE_RESOLVED_FILE,
      JSON.stringify([
        { name: 'Anthropic', vendor: 'customendpoint', apiKey: 'keep', models: [{ id: 'claude', name: 'Claude' }] },
        { name: LOCAL_PROVIDER_NAME, vendor: 'customendpoint', apiKey: 'old', models: [] },
      ]),
    )

    await applyClientConfigOverrides(VSCODE, VSCODE_FILE, MODEL)
    const entries = JSON.parse(readFile(VSCODE_RESOLVED_FILE)) as Array<Record<string, unknown>>

    // 别人的 provider 原封不动——条目数组形状下「只动目标键」就是这个意思。
    expect(entries[0]).toEqual({ name: 'Anthropic', vendor: 'customendpoint', apiKey: 'keep', models: [{ id: 'claude', name: 'Claude' }] })
    expect((entries[1] as { apiKey: string }).apiKey).toBe('sk-osw')
    expect(entries).toHaveLength(2)
  })

  it('is idempotent for a vscode provider list', async () => {
    await applyClientConfigDefaults(VSCODE)

    const [second] = await applyClientConfigDefaults(VSCODE)

    expect(second).toMatchObject({ status: 'unchanged', changeCount: 0 })
  })

  it('reports the primary vscode file after it has been filled', async () => {
    await applyClientConfigDefaults(VSCODE)

    expect(await overviewOf(VSCODE)).toMatchObject({ exists: true, autoFill: 'ready' })
  })

  it('refuses to overwrite a file it cannot parse', async () => {
    writeFile(CLAUDE_FILE, '{"model":')

    await expect(applyClientConfigOverrides(CLAUDE, CLAUDE_FILE, MODEL)).rejects.toMatchObject({ code: 'CLIENT_CONFIG_PARSE_FAILED' })
    // 没有解析成功就不能动文件，也不该留下一个「改动前」的版本。
    expect(readFile(CLAUDE_FILE)).toBe('{"model":')
    expect(await listClientConfigFileVersions(CLAUDE, CLAUDE_FILE)).toEqual([])
  })
})

describe('model catalogs', () => {
  it('merges enabled logical models into the claude code model picker without disturbing other settings', async () => {
    await seedModelCatalog()
    writeFile(
      CLAUDE_FILE,
      JSON.stringify({
        env: { ANTHROPIC_BASE_URL: 'https://api.anthropic.com' },
        permissions: { allow: ['Read'] },
        modelPicker: { keep: true, options: [{ model: 'old', label: 'Old', description: 'Old model' }] },
        theme: 'dark',
      }, null, 2),
    )

    const result = await applyClientConfigOverrides(CLAUDE, CLAUDE_FILE, MODEL)
    const written = JSON.parse(readFile(CLAUDE_FILE)) as {
      permissions: unknown
      theme: string
      modelPicker: Record<string, unknown>
    }

    expect(written.permissions).toEqual({ allow: ['Read'] })
    expect(written.theme).toBe('dark')
    expect(written.modelPicker).toEqual({ keep: true, options: CLAUDE_CATALOG_OPTIONS })
    expect(written.modelPicker).not.toHaveProperty('replaceBuiltInOptions')
    expect(result.changes).toContainEqual({
      path: 'modelPicker.options',
      before: expect.any(String),
      after: JSON.stringify(CLAUDE_CATALOG_OPTIONS),
    })

    const [again] = await applyClientConfigDefaults(CLAUDE)
    expect(again).toMatchObject({ status: 'unchanged', changeCount: 0 })
  })

  it('points codex config at an absolute catalog path and writes a deterministic generated file', async () => {
    await seedModelCatalog()
    const configResult = await applyClientConfigOverrides('codex', CODEX_FILE, MODEL)
    const catalogPath = fullPath(CODEX_CATALOG_FILE)
    const escapedCatalogPath = catalogPath.replace(/\\/g, '\\\\').replace(/"/g, '\\"')

    expect(readFile(CODEX_FILE)).toContain(`model_catalog_json = "${escapedCatalogPath}"`)
    expect(readFile(CODEX_FILE)).not.toContain('~/.codex/model-catalog.json')
    expect(configResult.changes).toContainEqual({ path: 'model_catalog_json', before: null, after: catalogPath })

    const preview = await previewClientConfigOverrides('codex', CODEX_CATALOG_FILE, MODEL)
    expect(fs.existsSync(catalogPath)).toBe(false)
    const previewDocument = JSON.parse(preview.content) as { models: Array<Record<string, unknown>> }
    expect(previewDocument.models.map(model => model.slug)).toEqual(['fast', 'fallback'])
    expect(Object.keys(previewDocument.models[0]!)).toEqual([
      'slug',
      'display_name',
      'description',
      'default_reasoning_level',
      'supported_reasoning_levels',
      'shell_type',
      'visibility',
      'supported_in_api',
      'priority',
      'availability_nux',
      'upgrade',
      'model_messages',
      'support_verbosity',
      'default_verbosity',
      'apply_patch_tool_type',
      'truncation_policy',
      'experimental_supported_tools',
    ])
    expect(previewDocument.models[0]).toMatchObject({
      slug: 'fast',
      display_name: 'OSW/fast',
      description: 'Fast queue',
      priority: 0,
      shell_type: 'unified_exec',
      visibility: 'list',
      supported_in_api: true,
    })
    expect(previewDocument.models[1]).toMatchObject({
      slug: 'fallback',
      display_name: 'OSW/fallback',
      description: 'Routed through One Switch',
      priority: 1,
    })
    expect(typeof previewDocument.models[0]!.priority).toBe('number')
    expect(preview.changes).toEqual([
      { path: 'models', before: null, after: JSON.stringify(previewDocument.models) },
    ])

    const applied = await applyClientConfigOverrides('codex', CODEX_CATALOG_FILE, MODEL)
    expect(readFile(CODEX_CATALOG_FILE)).toBe(preview.content)
    expect(applied.changes).toEqual(preview.changes)

    const again = await applyClientConfigOverrides('codex', CODEX_CATALOG_FILE, MODEL)
    expect(again.changes).toEqual([])
    expect(again.backedUp).toBeNull()
  })

  it('includes the codex catalog in one-click apply', async () => {
    await seedModelCatalog()

    const [codex] = await applyClientConfigDefaults('codex')

    expect(codex).toMatchObject({ status: 'applied', filePaths: [CODEX_FILE, CODEX_CATALOG_FILE] })
    expect(fs.existsSync(fullPath(CODEX_CATALOG_FILE))).toBe(true)

    const [again] = await applyClientConfigDefaults('codex')
    expect(again).toMatchObject({ status: 'unchanged', changeCount: 0, filePaths: [CODEX_FILE, CODEX_CATALOG_FILE] })
  })
})

describe('previewClientConfigOverrides', () => {
  it('shows the file that apply would write, without writing it', async () => {
    writeFile(CLAUDE_FILE, JSON.stringify({ model: 'opus' }))

    const preview = await previewClientConfigOverrides(CLAUDE, CLAUDE_FILE, MODEL)

    expect(JSON.parse(preview.content)).toMatchObject({ model: 'osw-model', env: { ANTHROPIC_BASE_URL: 'http://127.0.0.1:9300' } })
    expect(preview.changes).toContainEqual({ path: 'model', before: 'opus', after: 'osw-model' })
    // 预览不落盘、不产生版本：它只看，不动。
    expect(readFile(CLAUDE_FILE)).toBe(JSON.stringify({ model: 'opus' }))
    expect(await listClientConfigFileVersions(CLAUDE, CLAUDE_FILE)).toEqual([])
  })

  it('lists exactly the changes that the real apply then performs', async () => {
    writeFile(CLAUDE_FILE, JSON.stringify({ model: 'opus' }))

    const preview = await previewClientConfigOverrides(CLAUDE, CLAUDE_FILE, MODEL)
    const applied = await applyClientConfigOverrides(CLAUDE, CLAUDE_FILE, MODEL)

    // 预览与落盘必须出自同一份规划：两处各算一遍，界面说「会改 3 处」而按钮只改 2 处。
    expect(applied.changes).toEqual(preview.changes)
    expect(readFile(CLAUDE_FILE)).toBe(preview.content)
  })

  it('plans a file that does not exist yet without creating it', async () => {
    const preview = await previewClientConfigOverrides(CLAUDE, CLAUDE_FILE, MODEL)

    expect(preview.changes.length).toBeGreaterThan(0)
    expect(fs.existsSync(fullPath(CLAUDE_FILE))).toBe(false)
  })

  it('is empty once the file already points at the local service', async () => {
    await applyClientConfigOverrides(CLAUDE, CLAUDE_FILE, MODEL)

    const preview = await previewClientConfigOverrides(CLAUDE, CLAUDE_FILE, MODEL)

    // 列表页的「已生效」就是这个空数组。
    expect(preview.changes).toEqual([])
  })

  it('plans a file with no changes as an empty container, never as null', async () => {
    // dsh 的 `~/.dsh/config.yaml` 是一份空文件，而注册表里没有任何字段声明落在它上面：
    // 「改 0 处」但内容仍会被写下去。原来 `yaml` 会把这份空文档序列化成字面量 `null`，
    // 于是「一键生效」把一份空文件写成了一份坏文件。空内容就该是空内容。
    const preview = await previewClientConfigOverrides(DSH_FILE, DSH_CONFIG_FILE, MODEL)

    expect(preview.changes).toEqual([])
    expect(preview.content).toBe('[]\n')
  })

  it('replaces the null root this bug already wrote to disk', async () => {
    // 已经被写坏的文件：下一次保存把它换成空容器。用户不需要自己知道该填什么。
    writeFile(DSH_CONFIG_FILE, 'null\n')

    const preview = await previewClientConfigOverrides(DSH_FILE, DSH_CONFIG_FILE, MODEL)

    expect(preview.content).toBe('[]\n')
  })

  it('keeps a comment-only file a comment, not a null', async () => {
    writeFile(DSH_CONFIG_FILE, '# 我还没写\n')

    const preview = await previewClientConfigOverrides(DSH_FILE, DSH_CONFIG_FILE, MODEL)

    expect(preview.content).toBe('# 我还没写\n\n[]\n')
  })
})

describe('history', () => {
  it('restores an earlier version and keeps the one it replaced', async () => {
    await saveClientConfigContent(CLAUDE, CLAUDE_FILE, '{"a":1}')
    await saveClientConfigContent(CLAUDE, CLAUDE_FILE, '{"a":2}')
    const [earlier] = await listClientConfigFileVersions(CLAUDE, CLAUDE_FILE)

    expect(readClientConfigVersion(earlier!.id)!.content).toBe('{"a":1}')

    const result = await restoreClientConfigVersion(CLAUDE, CLAUDE_FILE, earlier!.id)

    expect(readFile(CLAUDE_FILE)).toBe('{"a":1}')
    expect(result.backedUp).toMatchObject({ preview: '{"a":2}', origin: 'restore' })
    expect((await listClientConfigFileVersions(CLAUDE, CLAUDE_FILE)).map(version => version.preview).sort()).toEqual(['{"a":1}', '{"a":2}'])
  })

  it('refuses an unknown version', async () => {
    await expect(restoreClientConfigVersion(CLAUDE, CLAUDE_FILE, 'ccv_nope')).rejects.toMatchObject({ code: 'NOT_FOUND', statusCode: 404 })
  })

  it('refuses a version that belongs to another file', async () => {
    // 备份的是**改动前**的内容，所以同一个文件要存两次才会留下第一个版本。
    await saveClientConfigContent(CLAUDE, '~/.claude/.credentials.json', '{"a":1}')
    await saveClientConfigContent(CLAUDE, '~/.claude/.credentials.json', '{"a":2}')
    const [stored] = await listClientConfigFileVersions(CLAUDE, '~/.claude/.credentials.json')

    await expect(restoreClientConfigVersion(CLAUDE, CLAUDE_FILE, stored!.id)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' })
  })

  it('refuses a disallowed path', async () => {
    // 白名单先于读文件生效：拒掉的路径不会被读、更不会被写。
    await expect(listClientConfigFileVersions(CLAUDE, '~/.ssh/id_rsa')).rejects.toMatchObject({ code: 'CLIENT_CONFIG_PATH_NOT_ALLOWED' })
  })

  it('returns null for an unknown version id', () => {
    expect(readClientConfigVersion('ccv_nope')).toBeNull()
  })
})

/** 列表行里的那个客户端。 */
async function overviewOf(clientKey: string) {
  const item = (await listClientConfigOverview()).find(entry => entry.clientKey === clientKey)
  if (!item) throw new Error(`no overview item for ${clientKey}`)
  return item
}

describe('listClientConfigOverview', () => {
  it('gives every registered client exactly one row, keyed on its primary file', async () => {
    const items = await listClientConfigOverview()

    expect(items.map(item => item.clientKey)).toEqual(AGENT_CLIENT_DEFINITIONS.map(client => client.key))
    for (const item of items) {
      expect(item.filePath).toBe(AGENT_CLIENT_DEFINITION_BY_KEY[item.clientKey]!.files[0]!.path)
    }
  })

  it('reports a not-yet-written file without running a coverage dry run', async () => {
    // 列表只报告主文件状态；空值给全，界面用 `—` 占位。
    expect(await overviewOf(CLAUDE)).toMatchObject({
      autoFill: 'ready',
      exists: false,
      modifiedTime: null,
      versionCount: 0,
      lastVersionTime: null,
    })
  })

  it('reports a file whose own syntax is broken as unparsable', async () => {
    writeFile(CLAUDE_FILE, '{"model":')

    expect(await overviewOf(CLAUDE)).toMatchObject({ autoFill: 'unparsable', exists: true })
  })

  it('reports the primary file without computing coverage', async () => {
    await applyClientConfigDefaults(CLAUDE)

    expect(await overviewOf(CLAUDE)).toMatchObject({ exists: true, versionCount: 0 })
  })

  it('omits the removed coverage fields even when the file points somewhere else', async () => {
    writeFile(CLAUDE_FILE, JSON.stringify({ env: { ANTHROPIC_BASE_URL: 'https://api.anthropic.com' } }))

    const claude = await overviewOf(CLAUDE)

    expect(claude).not.toHaveProperty('coverage')
    expect(claude).not.toHaveProperty('pendingChanges')
  })

  it('counts the versions of a client across all of its files', async () => {
    writeFile(CLAUDE_FILE, '{"a":1}')
    await saveClientConfigContent(CLAUDE, CLAUDE_FILE, '{"a":2}')

    const claude = await overviewOf(CLAUDE)

    expect(claude.versionCount).toBe(1)
    expect(claude.lastVersionTime).not.toBeNull()
  })
})

describe('applyClientConfigDefaults', () => {
  it('points one client at the local service', async () => {
    const [claude] = await applyClientConfigDefaults(CLAUDE)

    expect(claude).toMatchObject({ clientKey: CLAUDE, status: 'applied', filePaths: [CLAUDE_FILE], message: '' })
    expect(claude!.changeCount).toBeGreaterThan(0)
    // 文件原本不存在，没有可备份的旧内容。
    expect(claude!.newVersions).toBe(0)
    expect(readFile(CLAUDE_FILE)).toContain('127.0.0.1:9300')
  })

  it('is idempotent: a second run has nothing to write', async () => {
    await applyClientConfigDefaults(CLAUDE)

    const [second] = await applyClientConfigDefaults(CLAUDE)

    expect(second).toMatchObject({ status: 'unchanged', changeCount: 0, newVersions: 0 })
  })

  it('keeps the model name the user picked, without doubling the prefix', async () => {
    writeFile(OPENCODE_FILE, JSON.stringify({ model: `${LOCAL_PROVIDER_ID}/my-model` }))
    await applyClientConfigDefaults('opencode')

    // 第二次会先把文件里的模型名读回来再写一遍；不去前缀就会变成 osw/osw/my-model。
    const [again] = await applyClientConfigDefaults('opencode')

    expect(again).toMatchObject({ status: 'unchanged', changeCount: 0 })
    expect(JSON.parse(readFile(OPENCODE_FILE))).toMatchObject({ model: `${LOCAL_PROVIDER_ID}/my-model` })
  })

  it('reuses the model a codex config already names', async () => {
    writeFile(CODEX_FILE, 'model = "gpt-5"\n')

    const [codex] = await applyClientConfigDefaults('codex')

    // 模型名以文件里已有的为准；codex 没有小模型这一档，读它时找不到对应字段，
    // 那既不是报错也不该把模型写成兜底值。
    expect(codex).toMatchObject({ status: 'applied' })
    const content = readFile(CODEX_FILE)
    expect(content).toContain('model = "gpt-5"')
    expect(content).toContain(`[model_providers.${LOCAL_PROVIDER_ID}]`)
  })

  it('keeps a claude model that is named only on ANTHROPIC_MODEL', async () => {
    // 顶层 `model` 经常不写，模型名在 `env.ANTHROPIC_MODEL`。一键生效必须沿用这个名字，
    // 而不是因为角色的第一个字段是空的，就把 model / ANTHROPIC_MODEL / opus 整组写成兜底值 `default`。
    writeFile(
      CLAUDE_FILE,
      `${JSON.stringify({
        env: {
          ANTHROPIC_BASE_URL: 'https://api.anthropic.com',
          ANTHROPIC_MODEL: 'claude-sonnet-4-5',
          ANTHROPIC_SMALL_FAST_MODEL: 'claude-haiku-4-5',
        },
      })}\n`,
    )

    await applyClientConfigDefaults(CLAUDE)

    const written = JSON.parse(readFile(CLAUDE_FILE)) as { model?: string; env: Record<string, string> }
    expect(written.model).toBe('claude-sonnet-4-5')
    expect(written.env.ANTHROPIC_MODEL).toBe('claude-sonnet-4-5')
    expect(written.env.ANTHROPIC_DEFAULT_OPUS_MODEL).toBe('claude-sonnet-4-5')
    expect(written.env.ANTHROPIC_DEFAULT_OPUS_MODEL_NAME).toBe('claude-sonnet-4-5')
    expect(written.env.ANTHROPIC_SMALL_FAST_MODEL).toBe('claude-haiku-4-5')
    expect((await readClientConfigFile(CLAUDE, CLAUDE_FILE)).detected).toMatchObject({
      model: 'claude-sonnet-4-5',
      mainModel: 'claude-sonnet-4-5',
      smallFast: 'claude-haiku-4-5',
    })
  })

  it('fills the harness runtime settings with a route and a default model', async () => {
    const [harness] = await applyClientConfigDefaults(DSH_FILE)

    expect(harness).toMatchObject({ clientKey: DSH_FILE, status: 'applied' })
    // 写的是运行期热加载的那份 settings.yaml，而不是只读的 config.yaml 图层。
    expect(harness!.filePaths).toContain(DSH_SETTINGS_FILE)

    const settings = parse(readFile(DSH_SETTINGS_FILE)) as {
      'agent-default-model'?: { provider?: string; model?: string }
      'llm-pi-ai'?: {
        providers?: Record<string, { baseURL?: string; models?: Array<{ id?: string; reasoningEfforts?: unknown }> }>
      }
    }

    // 新会话的默认路由指向本机服务提供方（表项键 = provider id）。
    expect(settings['agent-default-model']).toMatchObject({ provider: LOCAL_PROVIDER_ID })
    // 手工声明的 provider 路由带上本机地址与 /v1，以及数组形态的模型清单。
    expect(settings['llm-pi-ai']?.providers?.[LOCAL_PROVIDER_ID]?.baseURL).toContain('127.0.0.1:9300/v1')
    const [model] = settings['llm-pi-ai']!.providers![LOCAL_PROVIDER_ID]!.models!
    expect(model).toMatchObject({ id: 'default' })
    // 手工声明的模型默认**一个推理档位都不声明**，于是 harness 打开会话选的档位会被拒为
    // UNSUPPORTED_REASONING_EFFORT——所以这份配方必须把档位连到线上拼写上；`off` 空值表示这一档
    // 支持但请求里什么都不发。
    expect(model.reasoningEfforts).toEqual({
      off: null,
      minimal: 'minimal',
      low: 'low',
      medium: 'medium',
      high: 'high',
      xhigh: 'xhigh',
      max: 'max',
    })
  })

  it('is idempotent for the harness too: a second run has nothing to write', async () => {
    await applyClientConfigDefaults(DSH_FILE)

    const [second] = await applyClientConfigDefaults(DSH_FILE)

    expect(second).toMatchObject({ clientKey: DSH_FILE, status: 'unchanged', changeCount: 0 })
  })

  it('refuses an unregistered client', async () => {
    await expect(applyClientConfigDefaults('nope')).rejects.toMatchObject({ code: 'NOT_FOUND', statusCode: 404 })
  })

  it('reports the file it could not fill instead of failing the whole run', async () => {
    writeFile(CLAUDE_FILE, '{"model":')

    const [claude] = await applyClientConfigDefaults(CLAUDE)

    // 一个文件坏了不影响其余客户端继续生效；但这一条必须把失败说出来，
    // 而不是报成「没有改动」——那是两种完全不同的下一步。
    expect(claude).toMatchObject({ clientKey: CLAUDE, status: 'failed', changeCount: 0, filePaths: [] })
    expect(claude!.message).toContain(CLAUDE_FILE)
    expect(readFile(CLAUDE_FILE)).toBe('{"model":')
  })

  it('touches every registered client when no key is given', async () => {
    const items = await applyClientConfigDefaults()

    expect(items.map(item => item.clientKey)).toEqual(AGENT_CLIENT_DEFINITIONS.map(client => client.key))
    // 注册表里每个客户端都有配方，所以「全部生效」不会跳过任何一个。
    expect(items.filter(item => item.status === 'applied').map(item => item.clientKey)).toEqual(['claude-code', 'codex', 'vscode', 'opencode', 'pi', 'deepseek-harness'])
    expect(items.filter(item => item.status === 'skipped')).toEqual([])
  })
})

describe('development environment', () => {
  /** 开发实例该用的那一套身份；正式那套是 `LOCAL_PROVIDER_ID` / `LOCAL_PROVIDER_NAME`。 */
  const DEVELOPMENT = resolveLocalProviderIdentity('development')

  /** 开发环境装不下第二套 provider、会被忽略的两个客户端。 */
  const SINGLE_PROVIDER_CLIENTS = ['claude-code'] as const

  it('writes the development provider name instead of the production one', async () => {
    // 这条用例就是整个改动要守住的东西：客户端配置文件全机只有一份，开发实例必须写**自己的**
    // 那一套名字。写正式的名字 = 用户真正在用的配置被改成指向 19300。
    configureClientConfigEnvironment('development')

    await applyClientConfigDefaults('codex')
    const content = readFile(CODEX_FILE)

    expect(content).toContain(`[model_providers.${DEVELOPMENT.id}]`)
    expect(content).toContain(`[model_providers.${DEVELOPMENT.id}]\nname = "${DEVELOPMENT.name}"`)
    expect(content).toContain(`model_provider = "${DEVELOPMENT.id}"`)
    // 正式那一条表项不存在，连名字都不该出现。
    expect(content).not.toContain(`[model_providers.${LOCAL_PROVIDER_ID}]`)
    expect(content).not.toContain(`"${LOCAL_PROVIDER_NAME}"`)
  })

  it('lets the development entry live side by side with the production one', async () => {
    // 多 provider 客户端的意义就在这里：两条表项共存，各指各的端口，谁都不用覆盖谁。
    writeFile(
      CODEX_FILE,
      [`[model_providers.${LOCAL_PROVIDER_ID}]`, `name = "${LOCAL_PROVIDER_NAME}"`, 'base_url = "http://127.0.0.1:9300"', ''].join('\n'),
    )

    configureClientConfigEnvironment('development')
    await applyClientConfigDefaults('codex')
    const content = readFile(CODEX_FILE)

    // 正式那一条原封不动。
    expect(content).toContain(`[model_providers.${LOCAL_PROVIDER_ID}]\nname = "${LOCAL_PROVIDER_NAME}"\nbase_url = "http://127.0.0.1:9300"`)
    // 开发那一条并排写进去。
    expect(content).toContain(`[model_providers.${DEVELOPMENT.id}]`)
  })

  it('spells the opencode model prefix with the development provider id', async () => {
    // 前缀是「那条表项」的键。前缀写 `osw/` 而表项叫 `osw-dev`，模型名就指到了正式那一条上去。
    configureClientConfigEnvironment('development')

    await applyClientConfigOverrides('opencode', OPENCODE_FILE, { ...MODEL, smallModel: 'osw-small' })
    const config = JSON.parse(readFile(OPENCODE_FILE)) as {
      model: string
      small_model: string
      provider: Record<string, unknown>
    }

    expect(config.model).toBe(`${DEVELOPMENT.id}/osw-model`)
    expect(config.small_model).toBe(`${DEVELOPMENT.id}/osw-small`)
    expect(Object.keys(config.provider)).toEqual([DEVELOPMENT.id])
  })

  it('leaves a development environment of its own behind, and still reads it back cleanly', async () => {
    // 前缀随环境变，去前缀也得按**当前环境**去：读不回来就会在第二次点击时叠成 `osw-dev/osw-dev/xxx`。
    configureClientConfigEnvironment('development')
    await applyClientConfigDefaults('opencode')

    const [again] = await applyClientConfigDefaults('opencode')

    expect(again).toMatchObject({ status: 'unchanged', changeCount: 0 })
  })

  it('refuses to write a client that can hold only one provider, in every entry point', async () => {
    // 这四种入口都可能在开发环境里被调到（界面按钮、列表页、接口直调），少拦一处就等于留了一个
    // 「把用户正式配置改掉」的后门。所以逐个都断言，而不是只测最外层那一个。
    configureClientConfigEnvironment('development')

    const [defaults] = await applyClientConfigDefaults(CLAUDE)
    expect(defaults).toMatchObject({ clientKey: CLAUDE, status: 'skipped', filePaths: [], changeCount: 0 })
    expect(defaults!.message).toContain('development')
    expect(fs.existsSync(fullPath(CLAUDE_FILE))).toBe(false)

    expect((await readClientConfigFile(CLAUDE, CLAUDE_FILE)).autoFill).toBe('unsupported-environment')
    expect(await overviewOf(CLAUDE)).toMatchObject({ autoFill: 'unsupported-environment' })
    await expect(applyClientConfigOverrides(CLAUDE, CLAUDE_FILE, MODEL)).rejects.toMatchObject({ code: 'CLIENT_CONFIG_CLIENT_NOT_SUPPORTED', statusCode: 400 })
    await expect(previewClientConfigOverrides(CLAUDE, CLAUDE_FILE, MODEL)).rejects.toMatchObject({ code: 'CLIENT_CONFIG_CLIENT_NOT_SUPPORTED', statusCode: 400 })
    expect(fs.existsSync(fullPath(CLAUDE_FILE))).toBe(false)
  })

  it('skips exactly the clients that cannot hold a second provider when filling everything', async () => {
    configureClientConfigEnvironment('development')

    const items = await applyClientConfigDefaults()

    expect(items.filter(item => item.status === 'skipped').map(item => item.clientKey)).toEqual([...SINGLE_PROVIDER_CLIENTS])
    // 其余全部照常生效，只是写的是开发那一套名字。
    expect(items.filter(item => item.status === 'applied').map(item => item.clientKey)).toEqual(['codex', 'vscode', 'opencode', 'pi', 'deepseek-harness'])
    // 被跳过的客户端一个文件都没碰。
    for (const clientKey of SINGLE_PROVIDER_CLIENTS) {
      const files = AGENT_CLIENT_DEFINITION_BY_KEY[clientKey]!.files
      for (const file of files) expect(fs.existsSync(fullPath(file.path))).toBe(false)
    }
  })

  it('still refuses a claude-code file that a production run wrote, then leaves it alone', async () => {
    // 真实场景：用户先用正式版跑过一次，`~/.claude/settings.json` 已经指向 9300；随后开开发版。
    // 开发版必须**一动不动**——那正是用户每天在用、且不会被 19300 实例路由到的那份配置。
    configureClientConfigEnvironment('production')
    await applyClientConfigDefaults(CLAUDE)
    const before = readFile(CLAUDE_FILE)

    configureClientConfigEnvironment('development')
    const [result] = await applyClientConfigDefaults(CLAUDE)

    expect(result).toMatchObject({ status: 'skipped', changeCount: 0 })
    expect(readFile(CLAUDE_FILE)).toBe(before)
  })

  it('answers the production identity again once the environment is reset', async () => {
    // 模块级状态可被覆盖，所以默认值得能回去——否则测试之间会互相污染，正式构建也可能残留。
    configureClientConfigEnvironment('development')
    expect((await readClientConfigFile(CLAUDE, CLAUDE_FILE)).autoFill).toBe('unsupported-environment')

    resetClientConfigEnvironment()
    expect((await readClientConfigFile(CLAUDE, CLAUDE_FILE)).autoFill).toBe('ready')
  })
})
