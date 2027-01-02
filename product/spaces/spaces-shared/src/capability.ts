import { assert } from '@platform/assert-shared/singleton';

export type CapabilityKey<T> = {
  readonly id: string;
  readonly bit: number;
  readonly read: (holder: object) => T | undefined;
  readonly write: (holder: object, value: T) => void;
};

const MAX_MASK_BITS = 30;
const capabilityBitById = new Map<string, number>();

export function capabilityBitOf(id: string): number {
  const existing = capabilityBitById.get(id);
  if (existing !== undefined) return existing;
  if (capabilityBitById.size >= MAX_MASK_BITS) return 0;
  const bit = 1 << capabilityBitById.size;
  capabilityBitById.set(id, bit);
  return bit;
}

export function defineCapability<T>(id: string): CapabilityKey<T> {
  assert.nonEmptyString(id, 'capability id must be non-empty');
  const bit = capabilityBitOf(id);
  const values = new WeakMap<object, T>();
  return Object.freeze({
    id,
    bit,
    read: (holder: object) => values.get(holder),
    write: (holder: object, value: T) => {
      values.set(holder, value);
    },
  });
}

export interface CapabilityMap {
  has<T>(key: CapabilityKey<T>): boolean;
  get<T>(key: CapabilityKey<T>): T | undefined;
  hasId(id: string): boolean;
  readonly ids: ReadonlySet<string>;
  readonly bitmask: number;
}

export interface CapabilityBuilder extends CapabilityMap {
  set<T>(key: CapabilityKey<T>, value: T): CapabilityBuilder;
  seal(): CapabilityMap;
}

function makeSealedMap(
  ids: ReadonlySet<string>,
  bitmask: number,
  holder: object | null
): CapabilityMap {
  return Object.freeze({
    ids,
    bitmask,
    has: <T>(key: CapabilityKey<T>) =>
      key.bit !== 0 ? (bitmask & key.bit) !== 0 : ids.has(key.id),
    hasId: (id: string) => ids.has(id),
    get: <T>(key: CapabilityKey<T>) =>
      holder === null ? undefined : key.read(holder),
  });
}

export function createCapabilityMap(): CapabilityBuilder {
  const holder = {};
  const ids = new Set<string>();
  let bitmask = 0;
  let frozen = false;

  const builder: CapabilityBuilder = {
    set<T>(key: CapabilityKey<T>, value: T): CapabilityBuilder {
      assert.ok(
        !frozen,
        `capability map is sealed; cannot register "${key.id}"`
      );
      assert.ok(!ids.has(key.id), `duplicate capability "${key.id}"`);
      key.write(holder, value);
      ids.add(key.id);
      bitmask |= key.bit;
      return builder;
    },
    has: (key) => (key.bit !== 0 ? (bitmask & key.bit) !== 0 : ids.has(key.id)),
    get: (key) => key.read(holder),
    hasId: (id) => ids.has(id),
    get ids(): ReadonlySet<string> {
      return ids;
    },
    get bitmask(): number {
      return bitmask;
    },
    seal(): CapabilityMap {
      assert.ok(!frozen, 'capability map is already sealed');
      frozen = true;
      return makeSealedMap(ids, bitmask, holder);
    },
  };

  return builder;
}

const EMPTY_IDS: ReadonlySet<string> = new Set();

export const EMPTY_CAPABILITIES: CapabilityMap = makeSealedMap(
  EMPTY_IDS,
  0,
  null
);

export function capabilityIdsMap(ids: Iterable<string>): CapabilityMap {
  const set = new Set<string>();
  let bitmask = 0;
  for (const id of ids) {
    assert.nonEmptyString(id, 'capability outline id must be non-empty');
    set.add(id);
    bitmask |= capabilityBitOf(id);
  }
  return makeSealedMap(set, bitmask, null);
}
