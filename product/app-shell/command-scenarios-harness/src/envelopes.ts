import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import type { Device } from '@product/command-contents-harness/people';
import type { Fields } from '@product/product-server-harness/commands';
import { fieldsIn } from '@product/product-server-harness/commands';
import type { Stock } from '@product/product-server-harness/recipes';
import { argumentsFrom } from '@product/product-server-harness/recipes';
import type { Envelope } from '@product/product-server-harness/requests';
import { controlsIn } from '@product/product-server-harness/room-visits';
import { nowOn } from '@product/product-server-harness/stage';
import type { World } from './world';

const FIRST_NUMBER = 1_000;

export type FieldChange = 'nul' | readonly string[];

export function isFieldChange(value: unknown): value is FieldChange {
  return (
    value === 'nul' ||
    (Array.isArray(value) && value.every((key) => typeof key === 'string'))
  );
}

export type Asked = {
  readonly change?: FieldChange;
  readonly name: string;
  readonly recipe: JsonValue;
  readonly near?: readonly string[];
};

const stockOf = (
  { memory, point, stage }: World,
  nextNumber: () => number
): Stock => ({
  contents: memory.contents,
  known: point.known,
  controls: controlsIn(stage),
  nextNumber,
});

export function argumentsAsOf(
  world: World,
  device: Device,
  { recipe, near = [] }: Pick<Asked, 'recipe' | 'near'>,
  madeMeanwhile = 0
): JsonValue {
  let made = world.memory.made + madeMeanwhile;
  const nextNumber = (): number => {
    made += 1;
    return made;
  };
  return argumentsFrom({ ...stockOf(world, nextNumber), near }, device, recipe);
}

export function argumentsNow(
  world: World,
  device: Device,
  recipe: JsonValue
): JsonValue {
  const { memory } = world;
  const nextNumber = (): number => {
    memory.made += 1;
    return memory.made;
  };
  return argumentsFrom(stockOf(world, nextNumber), device, recipe);
}

export function envelopeWith(
  { memory, stage }: World,
  device: Device,
  {
    id,
    name,
    args,
  }: Pick<Envelope, 'id' | 'name'> & {
    readonly args: JsonValue;
  }
): Envelope {
  return {
    id,
    name,
    args: JSON.stringify(args),
    clientId: `app-on-${device.name}`,
    seq: FIRST_NUMBER + memory.sent,
    createdAt: new Date(nowOn(stage)).toISOString(),
    originTraceparent: null,
  };
}

export function envelopeFor(
  world: World,
  device: Device,
  { name, recipe, change }: Asked
): Envelope {
  world.memory.sent += 1;
  const args = argumentsNow(world, device, recipe);
  const id = world.stage.session.ports.createId();
  const envelope = envelopeWith(world, device, { id, name, args });
  return change === undefined
    ? envelope
    : {
        ...envelope,
        args: JSON.stringify(changedFields(world, envelope, change)),
      };
}

function changedFields(
  world: World,
  envelope: Envelope,
  change: FieldChange
): Fields {
  const fields = fieldsIn(envelope.args);
  if (change === 'nul')
    return Object.fromEntries(
      Object.entries(fields).map(([key, value]) => [
        key,
        typeof value === 'string' ? `${value}\0` : value,
      ])
    );
  const previous = present(
    world.moments.at(-1)?.reactions[0]?.delivery.envelopes[0],
    'an earlier request'
  );
  assert.ok(
    previous.name === envelope.name,
    'only reuse fields of the same command'
  );
  const earlier = fieldsIn(previous.args);
  return {
    ...fields,
    ...Object.fromEntries(change.map((key) => [key, earlier[key]])),
  };
}
