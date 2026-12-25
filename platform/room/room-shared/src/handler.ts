import type { Clock } from '@platform/clock-shared/types';
import type { Message } from '@platform/message-shared/message';

import type { RoomEffect } from './types';

export type RoomEffectContext = {
  readonly topic: string;
  readonly clock: Clock;
  readonly now: number;
  readonly injectCommand: (args: {
    readonly id: string;
    readonly payload: Message;
    readonly identity: string;
  }) => void | Promise<void>;
};

export type RoomEffectHandler = {
  readonly apply: (
    effect: RoomEffect,
    ctx: RoomEffectContext
  ) => boolean | Promise<boolean>;
};

export async function applyRoomEffects(
  effects: readonly RoomEffect[],
  handlers: readonly RoomEffectHandler[],
  ctx: RoomEffectContext
): Promise<void> {
  for (const effect of effects) {
    let handled = false;
    for (const handler of handlers) {
      if (await handler.apply(effect, ctx)) {
        handled = true;
        break;
      }
    }
    if (!handled) {
      throw new Error(
        `Tiger: no RoomEffectHandler for effect type=${String(effect.type)}`
      );
    }
  }
}
