import type { JsonValue } from '@platform/test-runtime-shared/json';
import type { Trouble } from '@product/command-contents-harness/connection';
import { NO_TROUBLE } from '@product/command-contents-harness/connection';
import type { Device } from '@product/command-contents-harness/people';
import { argumentsFrom } from '@product/product-server-harness/recipes';
import { controlsIn } from '@product/product-server-harness/room-visits';
import type { AskingWorld } from './readers';

export type Wish = [what: string, recipe: JsonValue];

export function troubleAhead({ asking }: AskingWorld): Trouble {
  const { next } = asking.memory;
  asking.memory.next = NO_TROUBLE;
  return next;
}

export function argumentsOn(
  { memory, point, stage }: AskingWorld,
  device: Device,
  recipe: JsonValue
): JsonValue {
  const nextNumber = (): number => {
    memory.made += 1;
    return memory.made;
  };
  return argumentsFrom(
    {
      contents: memory.contents,
      known: point.known,
      controls: controlsIn(stage),
      nextNumber,
    },
    device,
    recipe
  );
}
