import { Assert } from '@platform/assert-shared/assert';
import type { Clock } from '@platform/clock-shared/types';
import {
  applyRoomEffects,
  type RoomEffectContext,
  type RoomEffectHandler,
} from '@platform/room-shared/handler';
import type { RoomEffect } from '@platform/room-shared/types';

const crash: Assert = Assert.crash();

export function createRoomEffectDelivery(args: {
  readonly handlers: readonly RoomEffectHandler[];
  readonly topic: string;
  readonly clock: Clock;
  readonly injectCommand: RoomEffectContext['injectCommand'];
}): (effects: readonly RoomEffect[]) => Promise<void> {
  return async (effects) => {
    if (effects.length === 0) return;
    crash.ok(
      args.handlers.length > 0,
      'Tiger: handle produced effects but RoomServer has no effectHandlers',
      { count: effects.length }
    );
    await applyRoomEffects(effects, args.handlers, {
      topic: args.topic,
      clock: args.clock,
      now: args.clock.now(),
      injectCommand: args.injectCommand,
    });
  };
}
