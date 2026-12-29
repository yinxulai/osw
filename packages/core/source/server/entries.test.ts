import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import type { AddressInfo } from 'node:net'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { closeDatabases, initDatabases } from '@server/database'
import { managementTokenFilePath, readManagementToken } from '@server/management/token-file'
import { startManagementServer, stopManagementServer, type ManagementServerOptions } from './entries'

const TOKEN = 'test-management-token'
const TOKEN_HEADER = 'x-osw-token'

let databaseDirectory: string
let temporaryDirectory: string | null = null

beforeAll(async () => {
  databaseDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'osw-entries-db-'))
  await initDatabases(databaseDirectory)
})

afterAll(async () => {
  await stopManagementServer()
  await closeDatabases()
  fs.rmSync(databaseDirectory, { recursive: true, force: true })
})

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined)
})

afterEach(async () => {
  await stopManagementServer()
  if (temporaryDirectory) fs.rmSync(temporaryDirectory, { recursive: true, force: true })
  temporaryDirectory = null
  vi.restoreAllMocks()
})

async function start(options: ManagementServerOptions = {}): Promise<{ server: http.Server; origin: string }> {
  const server = await startManagementServer({ host: '127.0.0.1', port: 0, ...options })
  const address = server.address() as AddressInfo
  return { server, origin: `http://127.0.0.1:${address.port}` }
}

function call(origin: string, apiPath: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${origin}${apiPath}`, { ...init, headers: { ...init.headers, [TOKEN_HEADER]: TOKEN } })
}

function createWebRoot(): string {
  temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'osw-entries-web-'))
  fs.writeFileSync(path.join(temporaryDirectory, 'index.html'), '<!doctype html><html><body>console</body></html>')
  return temporaryDirectory
}

describe('startManagementServer', () => {
  it('starts a real server and hands the same one back on a second call', async () => {
    const server = await startManagementServer({ host: '127.0.0.1', port: 0 })
    expect(server.listening).toBe(true)
    await expect(startManagementServer({ host: '127.0.0.1', port: 0 })).resolves.toBe(server)
  })

  it('shares one in-flight startup instead of racing two listens', async () => {
    const first = startManagementServer({ host: '127.0.0.1', port: 0, token: TOKEN })
    const second = startManagementServer({ host: '127.0.0.1', port: 0, token: TOKEN })
    expect(second).toBe(first)
    await expect(first).resolves.toBe(await second)
  })

  it('leaves process signal ownership to the host', async () => {
    const events = ['SIGINT', 'SIGTERM', 'uncaughtException', 'unhandledRejection'] as const
    const before = new Map(events.map(event => [event, new Set(process.listeners(event))]))

    await start()

    for (const event of events) {
      expect(process.listeners(event)).toHaveLength(before.get(event)!.size)
    }
  })

  it('rejects a port it cannot bind and forgets the failed attempt', async () => {
    const blocker = http.createServer()
    await new Promise<void>(resolve => blocker.listen(0, '127.0.0.1', resolve))
    const occupied = (blocker.address() as AddressInfo).port
    try {
      await expect(startManagementServer({ host: '127.0.0.1', port: occupied })).rejects.toMatchObject({ code: 'EADDRINUSE' })
      await expect(startManagementServer({ host: '127.0.0.1', port: 0 })).resolves.toMatchObject({ listening: true })
    } finally {
      await new Promise<void>(resolve => blocker.close(() => resolve()))
    }
  })
})

describe('the request boundary', () => {
  it('serves the console before any access check runs', async () => {
    const { origin } = await start({ webRoot: createWebRoot(), token: TOKEN })
    const response = await fetch(`${origin}/runtime-settings`)
    expect(await response.text()).toContain('console')
  })

  it('turns down an api request that carries no credential', async () => {
    const { origin } = await start({ environment: 'production', token: TOKEN })
    const response = await fetch(`${origin}/api/settings/get`, { method: 'POST' })
    expect(response.status).toBe(401)
    expect(await response.json()).toMatchObject({ status: 'UNAUTHORIZED', data: null })
  })

  it('answers a credentialed request through defineRouter', async () => {
    const { origin } = await start({ environment: 'production', token: TOKEN })
    const response = await call(origin, '/api/settings/get', { method: 'POST' })
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ status: 'SUCCESS' })
  })

  it('hides the development seed path in production as 404', async () => {
    const { origin } = await start({ environment: 'production', token: TOKEN })
    const response = await call(origin, '/api/development/seed', { method: 'POST' })
    expect(response.status).toBe(404)
  })
})

describe('the credential file', () => {
  function createDataDir(): string {
    temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'osw-entries-data-'))
    return temporaryDirectory
  }

  it('is written once the server is listening', async () => {
    const dataDir = createDataDir()
    await start({ token: TOKEN, dataDir })
    expect(await readManagementToken(dataDir)).toBe(TOKEN)
  })

  it.skipIf(process.platform === 'win32')('is readable only by its owner', async () => {
    const dataDir = createDataDir()
    await start({ token: TOKEN, dataDir })
    expect(fs.statSync(managementTokenFilePath(dataDir)).mode & 0o777).toBe(0o600)
  })

  it('is gone once the server stops', async () => {
    const dataDir = createDataDir()
    await start({ token: TOKEN, dataDir })
    await stopManagementServer()
    expect(await readManagementToken(dataDir)).toBeNull()
  })

  it('is not written when there is no credential to publish', async () => {
    const dataDir = createDataDir()
    await start({ dataDir })
    expect(await readManagementToken(dataDir)).toBeNull()
  })

  it('is not written when the host gave no data directory', async () => {
    await expect(start({ token: TOKEN })).resolves.toMatchObject({ server: { listening: true } })
  })
})

describe('stopManagementServer', () => {
  it('waits for an in-flight startup and then closes the listener', async () => {
    const pending = startManagementServer({ host: '127.0.0.1', port: 0, token: TOKEN })
    await stopManagementServer()
    expect((await pending).listening).toBe(false)
  })

  it('is a no-op when nothing is running', async () => {
    await expect(stopManagementServer()).resolves.toBeUndefined()
  })

  it('releases the port so a later start can bind the same one', async () => {
    const server = await startManagementServer({ host: '127.0.0.1', port: 0 })
    const port = (server.address() as AddressInfo).port
    await stopManagementServer()
    const restarted = await startManagementServer({ host: '127.0.0.1', port })
    expect((restarted.address() as AddressInfo).port).toBe(port)
  })
})
