import type { CloudBackupKind } from '@common/cloud-backup'
import {
  CONFIG_SNAPSHOT_FILE_NAME,
  CloudSyncConfigureRequestSchema,
  type CloudSyncConfigureRequest,
  type CloudSyncPullResult,
  type CloudSyncPushResult,
  type CloudSyncStatus,
  type CloudSyncTransferSummary,
  type ConfigSnapshot,
} from '@common/cloud-sync'
import type { SecretStore } from '@common/secret-store'
import type { Settings } from '@common/schemas'
import { AppError } from '@server/errors'
import { cloudBackupCredentialReference, getCloudBackupProvider, listCloudBackupDescriptors } from './backends'
import type { CloudBackupProvider } from './backends/contract'
import type { ConfigSnapshotExportResult } from './export-config-snapshot'
import type { ConfigSnapshotImportResult } from './import-config-snapshot'
import { decodeSnapshotDocument } from './snapshot-codec'

export interface CloudSyncServiceDependencies {
  readonly settings: {
    getSettings(): Promise<Settings>
    updateSettings(updates: Partial<Omit<Settings, 'id' | 'updatedTime'>>): Promise<Settings>
  }
  readonly secrets: Pick<SecretStore, 'get' | 'set' | 'delete'>
  exportConfigSnapshot(): Promise<ConfigSnapshotExportResult>
  importConfigSnapshot(input: unknown): Promise<ConfigSnapshotImportResult>
}

interface CloudBackupContext {
  provider: CloudBackupProvider
  credential: string
  target: string
}

/** Cloud sync orchestration over injected settings, secrets, and snapshot ports. */
export function createCloudSyncService(dependencies: CloudSyncServiceDependencies) {
  async function getCloudSyncStatus(): Promise<CloudSyncStatus> {
    const settings = await dependencies.settings.getSettings()
    const provider = getCloudBackupProvider(settings.cloudSyncProvider)
    const target = settings.cloudSyncTarget
    return {
      provider: settings.cloudSyncProvider,
      providers: listCloudBackupDescriptors(),
      credentialConfigured: (await readCredential(settings.cloudSyncProvider)) !== null,
      accountLabel: settings.cloudSyncAccountLabel,
      target,
      targetUrl: target ? provider.targetUrl(target) : '',
      lastPushedTime: settings.cloudSyncLastPushedTime,
      lastPulledTime: settings.cloudSyncLastPulledTime,
    }
  }

  async function configureCloudSync(body: unknown): Promise<CloudSyncStatus> {
    const request: CloudSyncConfigureRequest = CloudSyncConfigureRequestSchema.parse(body)
    if (request.provider !== undefined) await switchProvider(request.provider)

    const settings = await dependencies.settings.getSettings()
    if (request.credential !== undefined) await applyCredential(settings.cloudSyncProvider, request.credential)
    if (request.target !== undefined) await applyTarget(settings.cloudSyncProvider, request.target)
    return getCloudSyncStatus()
  }

  async function testCloudSync(): Promise<CloudSyncStatus> {
    const context = await requireContext()
    const label = await context.provider.verifyCredential(context.credential)
    if (context.target) {
      await context.provider.readDocument(context, CONFIG_SNAPSHOT_FILE_NAME)
    }
    const settings = await dependencies.settings.getSettings()
    if (label !== settings.cloudSyncAccountLabel) {
      await dependencies.settings.updateSettings({ cloudSyncAccountLabel: label })
    }
    return getCloudSyncStatus()
  }

  async function pushConfigSnapshot(): Promise<CloudSyncPushResult> {
    const context = await requireContext()
    const { snapshot, content } = await dependencies.exportConfigSnapshot()
    const result = await context.provider.writeDocument(context, { fileName: CONFIG_SNAPSHOT_FILE_NAME, content })

    await dependencies.settings.updateSettings({
      cloudSyncTarget: result.target,
      cloudSyncLastPushedTime: Date.now(),
      ...(result.created ? { cloudSyncLastPulledTime: 0 } : {}),
    })

    return {
      status: await getCloudSyncStatus(),
      pushed: summarizeSnapshot(snapshot),
      createdTarget: result.created,
    }
  }

  async function pullConfigSnapshot(): Promise<CloudSyncPullResult> {
    const context = await requireContext()
    if (!context.target) {
      throw new AppError('CLOUD_SYNC_NOT_CONFIGURED', 400, 'Nothing bound yet: upload once to create one')
    }

    const content = await context.provider.readDocument(context, CONFIG_SNAPSHOT_FILE_NAME)
    if (content === null) {
      throw new AppError('CLOUD_SYNC_REMOTE_FILE_MISSING', 404, `The remote location has no ${CONFIG_SNAPSHOT_FILE_NAME}`, {
        details: { fileName: CONFIG_SNAPSHOT_FILE_NAME },
      })
    }

    const { exportedAt, imported } = await dependencies.importConfigSnapshot(parseSnapshotContent(content))
    await dependencies.settings.updateSettings({ cloudSyncLastPulledTime: Date.now() })
    return { status: await getCloudSyncStatus(), pulled: imported, exportedAt }
  }

  async function switchProvider(kind: CloudBackupKind): Promise<void> {
    const settings = await dependencies.settings.getSettings()
    if (settings.cloudSyncProvider === kind) return
    await dependencies.settings.updateSettings({
      cloudSyncProvider: kind,
      cloudSyncTarget: '',
      cloudSyncAccountLabel: '',
      cloudSyncLastPushedTime: 0,
      cloudSyncLastPulledTime: 0,
    })
  }

  async function applyCredential(kind: CloudBackupKind, raw: string): Promise<void> {
    const credential = raw.trim()
    const reference = cloudBackupCredentialReference(kind)
    if (credential.length === 0) {
      await dependencies.secrets.delete(reference)
      await dependencies.settings.updateSettings({ cloudSyncAccountLabel: '' })
      return
    }
    const label = await getCloudBackupProvider(kind).verifyCredential(credential)
    await dependencies.secrets.set(reference, credential)
    await dependencies.settings.updateSettings({ cloudSyncAccountLabel: label })
  }

  async function applyTarget(kind: CloudBackupKind, raw: string): Promise<void> {
    const settings = await dependencies.settings.getSettings()
    const target = getCloudBackupProvider(kind).normalizeTarget(raw)
    if (target === settings.cloudSyncTarget) return
    await dependencies.settings.updateSettings({
      cloudSyncTarget: target,
      cloudSyncLastPushedTime: 0,
      cloudSyncLastPulledTime: 0,
    })
  }

  async function requireContext(): Promise<CloudBackupContext> {
    const settings = await dependencies.settings.getSettings()
    const credential = await readCredential(settings.cloudSyncProvider)
    if (!credential) {
      throw new AppError('CLOUD_SYNC_NOT_CONFIGURED', 400, `No ${settings.cloudSyncProvider} credential saved yet`)
    }
    return {
      provider: getCloudBackupProvider(settings.cloudSyncProvider),
      credential,
      target: settings.cloudSyncTarget,
    }
  }

  async function readCredential(kind: CloudBackupKind): Promise<string | null> {
    const credential = await dependencies.secrets.get(cloudBackupCredentialReference(kind))
    return credential && credential.length > 0 ? credential : null
  }

  return {
    getCloudSyncStatus,
    configureCloudSync,
    testCloudSync,
    pushConfigSnapshot,
    pullConfigSnapshot,
  }
}

function summarizeSnapshot(snapshot: ConfigSnapshot): CloudSyncTransferSummary {
  return {
    providers: snapshot.providers.length,
    models: snapshot.providers.reduce((total, provider) => total + provider.models.length, 0),
    logicalModels: snapshot.logicalModels.length,
    bindings: snapshot.bindings.length,
  }
}

function parseSnapshotContent(content: string): unknown {
  try {
    return JSON.parse(decodeSnapshotDocument(content))
  } catch (error) {
    if (error instanceof AppError) throw error
    throw new AppError(
      'CLOUD_SYNC_REMOTE_FILE_INVALID',
      502,
      `${CONFIG_SNAPSHOT_FILE_NAME} at the remote location is not valid JSON after base64 decoding`,
      { cause: error, details: { fileName: CONFIG_SNAPSHOT_FILE_NAME } },
    )
  }
}
