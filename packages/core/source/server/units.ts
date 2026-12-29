import {
  defineClient as defineCommonClient,
  defineConfig as defineCommonConfig,
  defineService as defineCommonService,
  defineStore as defineCommonStore,
  type ClientDefinition,
  type ClientUnit,
  type ConfigDefinition,
  type ConfigFromDefinition,
  type ConfigUnit,
  type ModuleKind,
  type ModuleUnit,
  type ServiceDefinition,
  type ServiceUnit,
  type StoreDefinition,
  type StoreUnit,
} from '@taicode/common-server'

/**
 * common-server intentionally keeps compiled unit definitions private. The management
 * test harness still needs those definitions to assemble a route's `uses` graph, so we
 * register a local copy while returning the original framework unit unchanged.
 */
export interface ServerUnitDefinition {
  readonly kind: ModuleKind
  readonly name: string
  readonly uses: readonly ModuleUnit[]
  readonly create: (context: unknown) => unknown | Promise<unknown>
  readonly init?: (value: unknown) => void | Promise<void>
}

const definitions = new WeakMap<object, ServerUnitDefinition>()

function register(unit: ModuleUnit, definition: ServerUnitDefinition): void {
  definitions.set(unit, Object.freeze(definition))
}

export function defineStore<Name extends string, Value, Env extends object = object>(
  definition: StoreDefinition<Name, Value, Env>,
): StoreUnit<Name, Value, Env> {
  const unit = defineCommonStore(definition)
  register(unit, {
    kind: 'store',
    name: definition.name,
    uses: [],
    create: context => definition.create(context as never),
    ...(definition.init === undefined ? {} : { init: value => definition.init?.(value as never) }),
  })
  return unit
}

function defineConfig<Name extends string, Value, Env extends object = object>(
  definition: ConfigDefinition<Name, Value, [], Env>,
): ConfigUnit<Name, Value, Env> {
  const unit = defineCommonConfig(definition)
  register(unit, {
    kind: 'config',
    name: definition.name,
    uses: definition.uses ?? [],
    create: context => definition.create(context as never),
    ...(definition.init === undefined ? {} : { init: value => definition.init?.(value as never) }),
  })
  return unit
}

function defineConfigFrom<Name extends string, Value, Env extends object = object>(
  definition: ConfigFromDefinition<Name, Value, [], Env>,
): ConfigUnit<Name, Value, Env> {
  const unit = defineCommonConfig.from(definition)
  register(unit, {
    kind: 'config',
    name: definition.name,
    uses: definition.uses ?? [],
    create: context => definition.loader(context as never),
  })
  return unit
}

export const defineConfigUnit = Object.assign(defineConfig, { from: defineConfigFrom })

export function defineClient<
  Name extends string,
  Value,
  Uses extends readonly (StoreUnit | ConfigUnit)[] = [],
>(
  definition: ClientDefinition<Name, Value, Uses>,
): ClientUnit<Name, Value> {
  const unit = defineCommonClient(definition)
  register(unit, {
    kind: 'client',
    name: definition.name,
    uses: definition.uses ?? [],
    create: context => definition.create(context as never),
    ...(definition.init === undefined ? {} : { init: value => definition.init?.(value as never) }),
  })
  return unit
}

export function defineService<
  Name extends string,
  Value,
  Uses extends readonly (StoreUnit | ConfigUnit | ClientUnit | ServiceUnit)[] = [],
>(
  definition: ServiceDefinition<Name, Value, Uses>,
): ServiceUnit<Name, Value> {
  const unit = defineCommonService(definition)
  register(unit, {
    kind: 'service',
    name: definition.name,
    uses: definition.uses ?? [],
    create: context => definition.create(context as never),
    ...(definition.init === undefined ? {} : { init: value => definition.init?.(value as never) }),
  })
  return unit
}

export function getServerUnitDefinition(unit: ModuleUnit): ServerUnitDefinition {
  const definition = definitions.get(unit)
  if (!definition) {
    throw new Error(`[server] unit "${unit.kind}:${unit.name}" must be declared through @server/server/units`)
  }
  return definition
}
