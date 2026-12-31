import { Assert } from '@platform/assert-shared/assert';
import type { Clock } from '@platform/clock-shared/types';
import {
  applyRoomEffects,
  type RoomEffectContext,
  type RoomEffectHandler,
} from '@platform/room-shared/handler';
import type { RoomEffect } from '@platform/room-shared/types';

const crash: Assert = Assert.crash();

export function createRoomEffectDelivery(
  room: {
    readonly module: {
      readonly effects: { readonly handlers: readonly RoomEffectHandler[] };
    };
    readonly effectHandlers?: readonly RoomEffectHandler[] | undefined;
    readonly topic: string;
    readonly clock: Clock;
  },
  injectCommand: RoomEffectContext['injectCommand']
): (effects: readonly RoomEffect[]) => Promise<void> {
  const { clock, effectHandlers = [], module, topic } = room;
  const handlers = [...effectHandlers, ...module.effects.handlers];
  return async (effects) => {
    if (effects.length === 0) return;
    crash.ok(
      handlers.length > 0,
      'Tiger: handle produced effects but RoomServer has no effectHandlers',
      { count: effects.length }
    );
    await applyRoomEffects(effects, handlers, {
      topic,
      clock,
      now: clock.now(),
      injectCommand,
    });
  };
}
