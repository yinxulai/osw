import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SecretStore } from '@common/secret-store'
import { CONFIG_SNAPSHOT_FILE_NAME, CONFIG_SNAPSHOT_FORMAT, CONFIG_SNAPSHOT_VERSION } from '@common/cloud-sync'
import type { ConfigSnapshot } from '@common/cloud-sync'
import { closeDatabases, getConfigDb, initDatabases } from '../database'
import { normalizeError } from '../errors'
import { createLogicalModel, createLogicalModelStore, getLogicalModelByModelId, listLogicalModels, listSchedulingPolicies, reorderLogicalModels, upsertSchedulingPolicy } from '@server/database/logical-model-store'
import { createModelStore, createProviderModelRoute, listProviderModels } from '@server/database/model-store'
import { createProviderStore, createProvider, listProviders } from '@server/database/provider-store'
import { createSettingsStore, getSettings } from '@server/database/settings-store'
import { configureSecretStore } from '@server/infrastructure/secrets/secret-store'
import { cloudBackupCredentialReference } from './cloud-sync/backends'
import { normalizeGistTarget } from './cloud-sync/backends/github-gist'
import { createConfigSnapshotExporter } from './cloud-sync/export-config-snapshot'
import { createConfigSnapshotImporter } from './cloud-sync/import-config-snapshot'
import { createCloudSyncService } from './cloud-sync/service'
import { createProviderBundleExporter } from './provider-transfer/export-provider-bundle'
import { createProviderBundleImporter } from './provider-transfer/import-provider-bundle'

/**
 * HTTP 出口整体替换成假实现：这里要验的是「拿到某个状态码之后我们怎么做」，
 * 不是 Node 的 HTTP 栈。真的打一次 GitHub 会让测试依赖网络与账号。
 */
const { requestHttpBuffered } = vi.hoisted(() => ({ requestHttpBuffered: vi.fn() }))

vi.mock('@server/infrastructure/network/core-network', () => ({
  coreNetworkClient: { requestHttpBuffered },
  createCoreNetworkClient: vi.fn(),
}))

const GIST_ID = 'a'.repeat(32)

let temporaryDirectory: string
let directories: string[]
let secrets: Map<string, string>
let secretStore: SecretStore
let exportConfigSnapshot: ReturnType<typeof createConfigSnapshotExporter>
let importConfigSnapshot: ReturnType<typeof createConfigSnapshotImporter>
let cloudSyncService: ReturnType<typeof createCloudSyncService>

const configureCloudSync = (body: unknown) => cloudSyncService.configureCloudSync(body)
const testCloudSync = () => cloudSyncService.testCloudSync()
const pushConfigSnapshot = () => cloudSyncService.pushConfigSnapshot()
const pullConfigSnapshot = () => cloudSyncService.pullConfigSnapshot()

function initializeServices(): void {
  const database = getConfigDb()
  const providers = createProviderStore(database)
  const models = createModelStore(database)
  const logicalModels = createLogicalModelStore(database)
  const settings = createSettingsStore(database)
  const exportProviderBundle = createProviderBundleExporter({ providers, models, secrets: secretStore })
  const importProviderBundle = createProviderBundleImporter({
    providers,
    models,
    logicalModels,
    secrets: secretStore,
    telemetry: { report: () => {} },
  })
  exportConfigSnapshot = createConfigSnapshotExporter({
    exportProviderBundle,
    listLogicalModels: logicalModels.listLogicalModels,
    listSchedulingPolicies: logicalModels.listSchedulingPolicies,
    listProviderModels: models.listProviderModels,
    listProviders: providers.listProviders,
  })
  importConfigSnapshot = createConfigSnapshotImporter({
    importProviderBundle,
    logicalModels,
    models,
    providers,
  })
  cloudSyncService = createCloudSyncService({
    settings,
    secrets: secretStore,
    exportConfigSnapshot,
    importConfigSnapshot,
  })
}

beforeEach(async () => {
  directories = []
  secrets = new Map()
  secretStore = {
    set: async (reference, value) => { secrets.set(reference, value) },
    get: async reference => secrets.get(reference) ?? null,
    delete: async reference => { secrets.delete(reference) },
  }
  configureSecretStore(secretStore)
  await restartWithEmptyDatabase()
  requestHttpBuffered.mockReset()
})

afterEach(async () => {
  await closeDatabases()
  for (const directory of directories) fs.rmSync(directory, { recursive: true, force: true })
})

/**
 * 关库、换一个空目录重开，用来模拟「另一台机器」。
 *
 * 不能原地 `initDatabases(同一个目录)`：磁盘上那些文件还在，那不是一台空机器，
 * 而断言「导入后变成这样」会因为本来就长这样而恒成立。
 */
async function restartWithEmptyDatabase(): Promise<void> {
  await closeDatabases()
  temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'osw-cloud-sync-'))
  directories.push(temporaryDirectory)
  await initDatabases(temporaryDirectory)
  initializeServices()
}

function githubReply(statusCode: number, payload: unknown): { statusCode: number; headers: Record<string, string>; body: string } {
  return { statusCode, headers: {}, body: JSON.stringify(payload) }
}

type GithubHandler = (body: unknown) => { statusCode: number; headers: Record<string, string>; body: string }

/** 出站连接器被替换成假实现，这里只看它被怎么调用。 */
type RequestOptions = { method: string }

/**
 * 按 `METHOD /path` 路由一个假的 GitHub，并把请求体原样交给处理器。
 * 未登记的组合直接抛错：静默返回 404 会让「忘了打桩」伪装成一条业务分支。
 */
function mockGithub(routes: Record<string, GithubHandler>): void {
  requestHttpBuffered.mockImplementation(async (url: URL, options: RequestOptions, body: Buffer) => {
    const handler = routes[`${options.method} ${url.pathname}`]
    if (!handler) throw new Error(`unexpected GitHub request: ${options.method} ${url.pathname}`)
    return handler(JSON.parse(body.toString('utf8') || 'null'))
  })
}

function gistPayload(id = GIST_ID): Record<string, unknown> {
  return { id, html_url: `https://gist.github.com/${id}`, updated_at: '2026-09-01T00:00:00Z' }
}

/** 远端快照文件的样子：Gist 把它放在 `files[文件名].content` 里。 */
function gistHolding(content: string): Record<string, unknown> {
  return { ...gistPayload(), files: { [CONFIG_SNAPSHOT_FILE_NAME]: { content } } }
}

/**
 * 把一段「远端文件内容」走完整的拉取链路应用回本机（过 Gist 读写、base64 解码、导入）。
 *
 * 不直接调 `importConfigSnapshot`：那样会跳过 base64 这一段，而 base64 正是这里要验的东西。
 */
async function pullSnapshotFrom(content: string): Promise<void> {
  mockGithub({
    'GET /user': () => githubReply(200, { login: 'octocat' }),
    [`GET /gists/${GIST_ID}`]: () => githubReply(200, gistHolding(content)),
  })
  await configureCloudSync({ credential: 'ghp_good', target: GIST_ID })
  await pullConfigSnapshot()
}

async function expectAppError(run: () => Promise<unknown>, code: string): Promise<void> {
  const error = await run().then(() => undefined, (value: unknown) => value)
  expect(normalizeError(error).code).toBe(code)
}

/** 取内建默认逻辑模型的**记录 id**：调度策略的外键永远是它，不是可路由的 `modelId`。 */
async function defaultLogicalModelRecordId(): Promise<string> {
  const record = await getLogicalModelByModelId('default')
  if (!record) throw new Error('内建默认逻辑模型缺失')
  return record.id
}

/** 取快照种子造出的 `lm_heavy` 的**记录 id**，导入之后它必然是本机新生成的一个。 */
async function heavyLogicalModelRecordId(): Promise<string> {
  const record = await getLogicalModelByModelId('lm_heavy')
  if (!record) throw new Error('lm_heavy 逻辑模型缺失')
  return record.id
}

/** 造一台「有东西可搬」的机器：一个供应商、两个模型、两个逻辑模型、两条绑定。 */
async function seedLocalConfiguration(): Promise<void> {
  const provider = await createProvider({ name: 'OpenAI', apiKeyReference: 'key_ref', timeoutMilliseconds: 30_000 })
  const model = await createProviderModelRoute({ providerId: provider.id, modelName: 'gpt-4o', priority: 0 })
  const other = await createProviderModelRoute({ providerId: provider.id, modelName: 'gpt-4o-mini', priority: 1 })
  const heavy = await createLogicalModel({ modelId: 'lm_heavy', description: 'expensive things' })
  await reorderLogicalModels([heavy.id, await defaultLogicalModelRecordId()])
  await upsertSchedulingPolicy({ logicalModelId: heavy.id, providerModelId: other.id, priority: 3 })
  await upsertSchedulingPolicy({ logicalModelId: await defaultLogicalModelRecordId(), providerModelId: model.id, priority: 0 })
}

describe('config snapshot', () => {
  it('base64-encodes the whole document, so the remote file is unreadable', async () => {
    await seedLocalConfiguration()
    secrets.set('key_ref', 'sk-super-secret')

    const { snapshot, content } = await exportConfigSnapshot()

    expect(snapshot.format).toBe(CONFIG_SNAPSHOT_FORMAT)
    expect(snapshot.version).toBe(CONFIG_SNAPSHOT_VERSION)
    // 整份编码：文件里不该出现任何能读出来的东西——供应商名、字段名、密钥都算。
    expect(content).not.toContain('sk-super-secret')
    expect(content).not.toContain('apiKey')
    expect(content).not.toContain('OpenAI')
    expect(content).not.toContain('osw/config-snapshot')
    expect(content).toMatch(/^[A-Za-z0-9+/]+={0,2}$/)
    // 编码不是加密：任何人解一下就拿到全部内容，包括密钥。这里把这个事实钉在测试里。
    const decoded = JSON.parse(Buffer.from(content, 'base64').toString('utf8'))
    expect(decoded.format).toBe(CONFIG_SNAPSHOT_FORMAT)
    expect(decoded.providers[0].apiKey).toBe('sk-super-secret')
  })

  it('writes the api key back onto a machine that never had one', async () => {
    await seedLocalConfiguration()
    secrets.set('key_ref', 'sk-super-secret')
    const { content } = await exportConfigSnapshot()

    // 换一台机器：空目录重开，再用同一个远端文件拉回来。
    await restartWithEmptyDatabase()
    await pullSnapshotFrom(content)

    const [provider] = await listProviders()
    // 新机器上的供应商是新建的，密钥引用也是新的；密钥本身必须跟着快照过来。
    expect(provider.apiKeyReference).not.toBe('key_ref')
    expect(secrets.get(provider.apiKeyReference)).toBe('sk-super-secret')
  })

  it('still reads a remote file written before the whole document was encoded', async () => {
    await seedLocalConfiguration()
    secrets.set('key_ref', 'sk-super-secret')
    const { snapshot } = await exportConfigSnapshot()

    // 旧版本推上去的就是 JSON 原文。升级后第一次拉取不该撞上「远端文件坏了」的假故障。
    await restartWithEmptyDatabase()
    await pullSnapshotFrom(JSON.stringify(snapshot))

    const [provider] = await listProviders()
    expect(provider.name).toBe('OpenAI')
    expect(secrets.get(provider.apiKeyReference)).toBe('sk-super-secret')
  })

  it('rejects a remote file that is neither base64 nor JSON', async () => {
    await seedLocalConfiguration()

    await expectAppError(() => pullSnapshotFrom('not base64!'), 'CLOUD_SYNC_REMOTE_FILE_INVALID')
    // 合法 base64 但解出来不是 JSON：报错要指向「文件坏了」，而不是「文件不存在」。
    await expectAppError(() => pullSnapshotFrom(Buffer.from('hello', 'utf8').toString('base64')), 'CLOUD_SYNC_REMOTE_FILE_INVALID')
  })
  it('round-trips providers, models, logical models and bindings into a fresh database', async () => {
    await seedLocalConfiguration()
    const { snapshot } = await exportConfigSnapshot()

    // 换一台机器：空目录重开，再用同一个文件拉回来。
    await restartWithEmptyDatabase()

    const result = await importConfigSnapshot(snapshot)

    expect(result.imported).toMatchObject({ providers: 1, models: 2, logicalModels: 2, bindings: 2 })
    expect((await listProviders()).map(provider => provider.name)).toEqual(['OpenAI'])
    expect((await listProviderModels()).map(model => model.modelName).sort()).toEqual(['gpt-4o', 'gpt-4o-mini'])
    expect((await listLogicalModels()).map(model => model.modelId)).toEqual(['lm_heavy', 'default'])
  })

  it('replaces the bindings of every logical model the snapshot mentions', async () => {
    await seedLocalConfiguration()
    const { snapshot } = await exportConfigSnapshot()
    await restartWithEmptyDatabase()

    await importConfigSnapshot(snapshot)

    const heavy = await listSchedulingPolicies(await heavyLogicalModelRecordId())
    expect(heavy).toHaveLength(1)
    expect(heavy[0]).toMatchObject({ priority: 3 })
  })

  it('drops bindings the snapshot no longer mentions, so removing a model from a queue survives the trip', async () => {
    await seedLocalConfiguration()
    const { snapshot } = await exportConfigSnapshot()
    const stripped: ConfigSnapshot = {
      ...snapshot,
      bindings: snapshot.bindings.filter(binding => binding.modelId !== 'lm_heavy'),
    }
    await restartWithEmptyDatabase()

    await importConfigSnapshot(stripped)

    expect(await listSchedulingPolicies(await heavyLogicalModelRecordId())).toEqual([])
  })

  it('leaves logical models the snapshot never mentions alone', async () => {
    await seedLocalConfiguration()
    const { snapshot } = await exportConfigSnapshot()
    await restartWithEmptyDatabase()
    await createLogicalModel({ modelId: 'lm_local_only' })

    await importConfigSnapshot(snapshot)

    expect((await listLogicalModels()).map(model => model.modelId)).toContain('lm_local_only')
  })

  it('rejects a file that is not a snapshot with a validation error', async () => {
    await expectAppError(() => importConfigSnapshot({ hello: 'world' }), 'VALIDATION_ERROR')
  })
})

describe('gist target normalization', () => {
  it('accepts a bare id and any of its url forms', () => {
    expect(normalizeGistTarget(GIST_ID)).toBe(GIST_ID)
    expect(normalizeGistTarget(`https://gist.github.com/octocat/${GIST_ID}`)).toBe(GIST_ID)
    expect(normalizeGistTarget(`https://gist.github.com/${GIST_ID}#file-osw-config-json`)).toBe(GIST_ID)
    expect(normalizeGistTarget(`  ${GIST_ID}?plain=1  `)).toBe(GIST_ID)
  })

  it('treats an empty string as unbind and everything else as an error', async () => {
    expect(normalizeGistTarget('')).toBe('')
    await expectAppError(async () => normalizeGistTarget('https://example.com/not-a-gist'), 'VALIDATION_ERROR')
  })
})

describe('cloud sync service', () => {
  it('refuses to save a credential the storage does not accept', async () => {
    mockGithub({ 'GET /user': () => githubReply(401, { message: 'Bad credentials' }) })

    await expectAppError(() => configureCloudSync({ credential: 'ghp_bad' }), 'CLOUD_SYNC_AUTH_FAILED')
    // 失败的凭据不能落库，否则用户只会在第一次上传时才发现它不可用。
    expect(secrets.size).toBe(0)
  })

  it('saves the credential under the reference of its own storage, together with the account it belongs to', async () => {
    mockGithub({ 'GET /user': () => githubReply(200, { login: 'octocat' }) })

    await configureCloudSync({ credential: 'ghp_good' })

    // 按承载方式分开存：换回旧后端时那份凭据还得在。
    expect(secrets.get(cloudBackupCredentialReference('github-gist'))).toBe('ghp_good')
    expect(Array.from(secrets.keys())).toEqual(['cloud_backup_credential.github-gist'])
    expect((await getSettings()).cloudSyncAccountLabel).toBe('@octocat')
  })

  it('separates "the storage said no" from "the storage was not reachable"', async () => {
    requestHttpBuffered.mockRejectedValue(new Error('getaddrinfo ENOTFOUND api.github.com'))

    // 复用 NETWORK_ERROR 会让界面提示「连不上本地服务」，把排查方向带偏。
    await expectAppError(() => configureCloudSync({ credential: 'ghp_any' }), 'CLOUD_SYNC_UNREACHABLE')
  })

  it('creates a secret gist on the first push and remembers its id', async () => {
    let createdBody: unknown
    mockGithub({
      'GET /user': () => githubReply(200, { login: 'octocat' }),
      'POST /gists': body => {
        createdBody = body
        return githubReply(201, gistPayload())
      },
    })
    await configureCloudSync({ credential: 'ghp_good' })
    await seedLocalConfiguration()

    const result = await pushConfigSnapshot()

    expect(result.createdTarget).toBe(true)
    expect(result.pushed).toMatchObject({ providers: 1, models: 2, logicalModels: 2, bindings: 2 })
    expect(result.status.target).toBe(GIST_ID)
    expect(result.status.targetUrl).toBe(`https://gist.github.com/${GIST_ID}`)
    const settings = await getSettings()
    expect(settings.cloudSyncTarget).toBe(GIST_ID)
    expect(settings.cloudSyncLastPushedTime).toBeGreaterThan(0)
    expect(createdBody).toMatchObject({ public: false })
    // 推上去的正文是整份 base64，不是能直接读的 JSON——供应商名不该在文件里露出来。
    const files = (createdBody as { files: Record<string, { content: string }> }).files
    const content = files[CONFIG_SNAPSHOT_FILE_NAME].content
    expect(content).toMatch(/^[A-Za-z0-9+/]+={0,2}$/)
    expect(content).not.toContain('OpenAI')
  })

  it('lists the storages the client may choose from and marks the active one', async () => {
    const status = await configureCloudSync({ provider: 'github-gist' })

    expect(status.provider).toBe('github-gist')
    // 后端自述里给的是 key，界面自己去翻；这里只保证列表与当前项都存在。
    expect(status.providers.map(item => item.kind)).toEqual(['github-gist'])
    expect(status.providers[0].labelKey).toContain('githubGist')
  })

  it('keeps the binding when the same storage is selected again', async () => {
    mockGithub({ 'GET /user': () => githubReply(200, { login: 'octocat' }) })
    await configureCloudSync({ credential: 'ghp_good', target: GIST_ID })

    // 重复选中同一个后端不该被当成「换后端」，否则用户手滑一下绑定就没了。
    await configureCloudSync({ provider: 'github-gist' })

    expect((await getSettings()).cloudSyncTarget).toBe(GIST_ID)
  })

  it('pulls a snapshot another machine wrote and applies it here', async () => {
    await seedLocalConfiguration()
    const { content } = await exportConfigSnapshot()
    await restartWithEmptyDatabase()
    mockGithub({
      'GET /user': () => githubReply(200, { login: 'octocat' }),
      [`GET /gists/${GIST_ID}`]: () => githubReply(200, gistHolding(content)),
    })
    await configureCloudSync({ credential: 'ghp_good', target: GIST_ID })

    const result = await pullConfigSnapshot()

    expect(result.pulled).toMatchObject({ providers: 1, models: 2, logicalModels: 2, bindings: 2 })
    expect((await listProviders()).map(provider => provider.name)).toEqual(['OpenAI'])
    expect((await getSettings()).cloudSyncLastPulledTime).toBeGreaterThan(0)
  })

  it('reports a gist that has no snapshot file instead of importing nonsense', async () => {
    mockGithub({ 'GET /user': () => githubReply(200, { login: 'octocat' }) })
    await configureCloudSync({ credential: 'ghp_good', target: GIST_ID })
    mockGithub({ [`GET /gists/${GIST_ID}`]: () => githubReply(200, gistPayload()) })

    await expectAppError(() => pullConfigSnapshot(), 'CLOUD_SYNC_REMOTE_FILE_MISSING')
  })

  it('reports a remote file that is not valid JSON as a file problem, not as a missing one', async () => {
    mockGithub({
      'GET /user': () => githubReply(200, { login: 'octocat' }),
      [`GET /gists/${GIST_ID}`]: () => githubReply(200, gistHolding('{ not json at all')),
    })
    await configureCloudSync({ credential: 'ghp_good', target: GIST_ID })

    await expectAppError(() => pullConfigSnapshot(), 'CLOUD_SYNC_REMOTE_FILE_INVALID')
  })

  it('refuses to talk to the storage before a credential is saved', async () => {
    await expectAppError(() => pushConfigSnapshot(), 'CLOUD_SYNC_NOT_CONFIGURED')
  })
})

/**
 * 「试一下」与「同步一下」的差别：它只问「这份凭据看得见这个远端吗」，
 * 一点数据都不该动。下面三条把这三件事分开验：提问、不带数据、以及账号名只在变了才写回。
 */
describe('cloud sync test', () => {
  it('verifies the credential and reads the bound remote without transferring anything', async () => {
    mockGithub({
      'GET /user': () => githubReply(200, { login: 'octocat' }),
      [`GET /gists/${GIST_ID}`]: () => githubReply(200, gistPayload()),
    })
    await configureCloudSync({ credential: 'ghp_good', target: GIST_ID })
    requestHttpBuffered.mockClear()

    const status = await testCloudSync()

    expect(status.credentialConfigured).toBe(true)
    expect(status.accountLabel).toBe('@octocat')
    // 恰好两次：问一次「我是谁」，读一次远端文件确认权限。写入远端或本地都不该发生。
    expect(requestHttpBuffered.mock.calls.map(call => (call[1] as RequestOptions).method)).toEqual(['GET', 'GET'])
    expect((await getSettings()).cloudSyncLastPushedTime).toBe(0)
  })

  it('does not read any remote file when nothing is bound yet', async () => {
    mockGithub({ 'GET /user': () => githubReply(200, { login: 'octocat' }) })
    await configureCloudSync({ credential: 'ghp_good' })
    requestHttpBuffered.mockClear()

    const status = await testCloudSync()

    expect(status.target).toBe('')
    expect(requestHttpBuffered).toHaveBeenCalledOnce()
  })

  it('refreshes the cached account label, because the token may now belong to someone else', async () => {
    mockGithub({
      'GET /user': () => githubReply(200, { login: 'octocat' }),
      [`GET /gists/${GIST_ID}`]: () => githubReply(200, gistPayload()),
    })
    await configureCloudSync({ credential: 'ghp_good', target: GIST_ID })
    expect((await getSettings()).cloudSyncAccountLabel).toBe('@octocat')

    mockGithub({
      'GET /user': () => githubReply(200, { login: 'hubot' }),
      [`GET /gists/${GIST_ID}`]: () => githubReply(200, gistPayload()),
    })
    const status = await testCloudSync()

    expect(status.accountLabel).toBe('@hubot')
    expect((await getSettings()).cloudSyncAccountLabel).toBe('@hubot')
  })

  it('reports a credential the storage does not accept as a credential problem', async () => {
    // 先绑上凭据（此时后端是通的），再把令牌换成后端不认的那一把。
    // 否则 401 会在保存那一步就抛出来，验不到「试一下」自己的分类。
    mockGithub({
      'GET /user': () => githubReply(200, { login: 'octocat' }),
      [`GET /gists/${GIST_ID}`]: () => githubReply(200, gistPayload()),
    })
    await configureCloudSync({ credential: 'ghp_good', target: GIST_ID })
    addressesCredentialThatBecameInvalid()

    await expectAppError(() => testCloudSync(), 'CLOUD_SYNC_AUTH_FAILED')
  })

  /** 「令牌在保存之后失效了」——这是「试一下」存在的理由。 */
  function addressesCredentialThatBecameInvalid(): void {
    mockGithub({
      'GET /user': () => githubReply(401, { message: 'Bad credentials' }),
      [`GET /gists/${GIST_ID}`]: () => githubReply(401, { message: 'Bad credentials' }),
    })
  }
})
