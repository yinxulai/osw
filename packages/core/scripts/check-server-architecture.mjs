import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { log } from '../../toolkit/scripts/lib/log.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const serverRoot = path.join(root, 'packages/core/source/server')
const routesRoot = path.join(serverRoot, 'routes')
const unitRoots = {
  store: path.join(serverRoot, 'stores'),
  config: path.join(serverRoot, 'configs'),
  client: path.join(serverRoot, 'clients'),
  service: path.join(serverRoot, 'services'),
}

const IMPORT_PATTERN = /(?:from|import\(|require\()\s*['"]([^'"]+)['"]/g
const FORBIDDEN_ROUTE_IMPORTS = [
  { pattern: /^@server\/database(?:\/|$)/, why: 'routes must obtain persistence through services' },
  { pattern: /^@server\/infrastructure(?:\/|$)/, why: 'routes must obtain external adapters through services or clients' },
  { pattern: /^@server\/management(?:\/|$)/, why: 'routes must not call management domain modules directly' },
  { pattern: /^@server\/proxy(?:\/|$)/, why: 'routes must not call proxy internals directly' },
  { pattern: /^@server\/telemetry(?:\/|$)/, why: 'routes must obtain telemetry through services or clients' },
  { pattern: /^@server\/client-config(?:\/|$)/, why: 'routes must obtain client config behavior through services' },
]

async function collectTypescriptFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true })
  const files = []
  for (const entry of entries) {
    const target = path.join(directory, entry.name)
    if (entry.isDirectory()) {
      files.push(...await collectTypescriptFiles(target))
      continue
    }
    if (entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')) files.push(target)
  }
  return files
}

function relative(file) {
  return path.relative(root, file).replaceAll(path.sep, '/')
}

function canonicalize(specifier, file) {
  if (!specifier.startsWith('.')) return specifier
  const resolved = path.resolve(path.dirname(file), specifier).replaceAll(path.sep, '/')
  const sourceRoot = `${root.replaceAll(path.sep, '/')}/packages/core/source/`
  const contractsRoot = `${root.replaceAll(path.sep, '/')}/packages/contracts/source/`
  if (resolved.startsWith(sourceRoot)) return `@server/${resolved.slice(sourceRoot.length)}`
  if (resolved.startsWith(contractsRoot)) return `@common/${resolved.slice(contractsRoot.length)}`
  return specifier
}

function readSpecifiers(source) {
  return [...source.matchAll(IMPORT_PATTERN)].map(match => match[1])
}

function parseNamedImports(source) {
  const imports = new Map()
  for (const match of source.matchAll(/import\s*\{([^}]+)\}\s*from\s*['"][^'"]+['"]/g)) {
    for (const raw of match[1].split(',')) {
      const cleaned = raw.trim().replace(/^type\s+/, '')
      if (!cleaned) continue
      const [imported, local = imported] = cleaned.split(/\s+as\s+/)
      imports.set(local.trim(), imported.trim())
    }
  }
  return imports
}

function parseArray(source, field) {
  const match = source.match(new RegExp(`\\b${field}:\\s*\\[([\\s\\S]*?)\\]`))
  if (!match) return []
  return [...match[1].matchAll(/\b[A-Za-z_$][\w$]*\b/g)]
    .map(match => match[0])
    .filter(name => name !== 'as' && name !== 'const')
}

function parseUses(source) {
  const match = source.match(/\buses:\s*\[([\s\S]*?)\]\s*as\s+const/)
  if (!match) return []
  return [...match[1].matchAll(/\b[A-Za-z_$][\w$]*\b/g)].map(match => match[0])
}

async function main() {
  log.title('Server architecture check')
  const violations = []
  const units = new Map()

  for (const [kind, directory] of Object.entries(unitRoots)) {
    const files = await collectTypescriptFiles(directory)
    for (const file of files) {
      if (path.basename(file) === 'index.ts') continue
      const source = await readFile(file, 'utf8')
      for (const match of source.matchAll(
        /export\s+const\s+([A-Za-z_$][\w$]*)\s*=\s*define(?:Store|ConfigUnit|Config|Client|Service)(?:<[^>]+>)?\s*\(\s*\{[\s\S]*?\bname:\s*['"]([^'"]+)['"]/g,
      )) {
        units.set(match[1], { kind, name: match[2], file })
      }
    }
  }

  const appFile = path.join(serverRoot, 'app.ts')
  const appSource = await readFile(appFile, 'utf8')
  const registered = {
    store: new Set(parseArray(appSource, 'stores')),
    config: new Set(parseArray(appSource, 'configs')),
    client: new Set(parseArray(appSource, 'clients')),
    service: new Set(parseArray(appSource, 'services')),
  }

  for (const [identifier, unit] of units) {
    if (!registered[unit.kind].has(identifier)) {
      violations.push(`${relative(unit.file)}: ${unit.kind} "${unit.name}" is not registered in server/app.ts`)
    }
  }

  const routeFiles = await collectTypescriptFiles(routesRoot)
  let routeGroupCount = 0
  for (const file of routeFiles) {
    const source = await readFile(file, 'utf8')
    const fileRelative = relative(file)

    for (const raw of readSpecifiers(source)) {
      const specifier = canonicalize(raw, file)
      const hit = FORBIDDEN_ROUTE_IMPORTS.find(rule => rule.pattern.test(specifier))
      if (hit) violations.push(`${fileRelative}: imports ${specifier} (${hit.why})`)
    }

    if (path.basename(file) === 'define.ts') continue
    if (/\bdefineRouter\s*\(/.test(source)) {
      violations.push(`${fileRelative}: define routes through routeGroup(...) so their unit dependencies stay explicit`)
    }
    if (/\bget(?:Config|Data)Db\s*\(/.test(source)) {
      violations.push(`${fileRelative}: calls a global database handle directly`)
    }
    if (/\.parse\s*\(/.test(source)) {
      violations.push(`${fileRelative}: parses request input inside a route handler; declare a request schema instead`)
    }
    if (/\bcontext\.stores\b/.test(source)) {
      violations.push(`${fileRelative}: reads context.stores; routes may only use declared configs, clients, and services`)
    }
    if (/routeGroup\s*\(\s*(?:\)|\[\s*\]\s*\))/.test(source)) {
      violations.push(`${fileRelative}: routeGroup must declare at least one unit in uses`)
    }

    const imports = parseNamedImports(source)
    for (const match of source.matchAll(/routeGroup\s*\(\s*\[([\s\S]*?)\]\s*as\s+const\s*\)/g)) {
      routeGroupCount += 1
      const identifiers = [...match[1].matchAll(/\b[A-Za-z_$][\w$]*\b/g)].map(item => item[0])
      if (identifiers.length === 0) {
        violations.push(`${fileRelative}: routeGroup uses is empty`)
        continue
      }
      for (const alias of identifiers) {
        const identifier = imports.get(alias) ?? alias
        const unit = units.get(identifier)
        if (!unit) {
          violations.push(`${fileRelative}: cannot resolve route dependency "${alias}"`)
          continue
        }
        if (unit.kind === 'store') {
          violations.push(`${fileRelative}: routeGroup must not expose store "${unit.name}" directly`)
          continue
        }
        if (!registered[unit.kind].has(identifier)) {
          violations.push(`${fileRelative}: route dependency ${unit.kind}:${unit.name} is not registered in server/app.ts`)
        }
        const view = `${unit.kind}s.${unit.name}`
        if (!source.includes(`context.${view}`)) {
          violations.push(`${fileRelative}: declares ${unit.kind}:${unit.name} but never uses context.${view}`)
        }
      }
    }
  }

  const serviceFiles = await collectTypescriptFiles(unitRoots.service)
  for (const file of serviceFiles) {
    if (path.basename(file) === 'index.ts') continue
    const fileRelative = relative(file)
    const source = await readFile(file, 'utf8')
    if (/\bget(?:Config|Data)Db\s*\(/.test(source)) {
      violations.push(`${fileRelative}: service calls a global database handle instead of using injected stores`)
    }
    for (const identifier of parseUses(source)) {
      const unit = units.get(identifier)
      if (!unit) {
        violations.push(`${fileRelative}: cannot resolve declared dependency "${identifier}"`)
        continue
      }
      const view = `${unit.kind}s.${unit.name}`
      if (!source.includes(`context.${view}`)) {
        violations.push(`${fileRelative}: declares ${unit.kind}:${unit.name} but never uses context.${view}`)
      }
    }
  }

  if (violations.length > 0) {
    log.error(`Server architecture check failed (${violations.length} violations)`)
    for (const violation of violations) console.log(`  ${violation}`)
    process.exit(1)
  }

  log.info(`${units.size} units registered; ${routeGroupCount} route groups across ${routeFiles.length} route files`)
  log.success('Server architecture boundaries respected')
}

main()
