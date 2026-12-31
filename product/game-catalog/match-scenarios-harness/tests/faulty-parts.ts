import { present } from '@platform/assert-shared/present';
import { CancelScheduleEffect } from '@platform/room-shared/builtin';
import type { MutationCtx } from '@platform/sync-engine-shared/mutations-types';
import type { Consumer } from '@product/command-server-harness/command-server';
import type { ServerRoomModule } from '@product/command-server-harness/server-rooms';
import type { MatchRoomGame } from '@product/game-matchmaking-shared/match-room';
import {
  MultiplayerGameChanged,
  matchRoomGame,
} from '@product/game-matchmaking-shared/match-room';
import type { MatchParts, MatchServices } from '../src/parts';
import { PRODUCTION_PARTS } from '../src/parts';

export type RoomCommand = Parameters<ServerRoomModule['decide']>[1];
type Delivery = Parameters<Consumer['handler']>[0];
type Args = Readonly<Record<string, unknown>>;
type Run = (ctx: MutationCtx, args: Args) => Promise<void>;

type Rooms = NonNullable<MatchServices['rooms']>;

function serving(
  change: (services: MatchServices) => Partial<MatchServices>
): MatchParts {
  return {
    ...PRODUCTION_PARTS,
    services: (rooms, games) => {
      const services = PRODUCTION_PARTS.services(rooms, games);
      return { ...services, ...change(services) };
    },
  };
}

function replicated(mutations: MatchServices['mutations'], name: string) {
  const mutation = present(mutations[name], `the command ${name}`);
  if (mutation.execution === 'server')
    throw new Error(`No replicated implementation for ${name}`);
  return mutation;
}

export function running(
  names: readonly string[],
  change: (run: Run) => Run
): MatchParts {
  return serving(({ mutations }) => ({
    mutations: {
      ...mutations,
      ...Object.fromEntries(
        names.map((name) => {
          const mutation = replicated(mutations, name);
          const run: Run = async (ctx, args) => mutation.run(ctx, args);
          return [name, { ...mutation, run: change(run) }];
        })
      ),
    },
  }));
}

export function afterCommands(
  names: readonly string[],
  spoil: (ctx: MutationCtx, args: Args) => Promise<unknown>
): MatchParts {
  return running(names, (run) => async (ctx, args) => {
    await run(ctx, args);
    await spoil(ctx, args);
  });
}

type Deliver = (ctx: Delivery) => ReturnType<Consumer['handler']>;

function alterDeliveries(
  ids: readonly string[],
  alter: (deliver: Deliver) => Deliver
): MatchParts {
  function wrap(consumer: Consumer): Consumer {
    if (!ids.includes(consumer.id)) return consumer;
    const { prepareAndBind, handler } = consumer;
    if (prepareAndBind !== undefined)
      return {
        ...consumer,
        prepareAndBind: async (ctx, payload) =>
          alter(await prepareAndBind(ctx, payload)),
      };
    return {
      ...consumer,
      handler: (ctx, payload) =>
        alter((delivery) => handler(delivery, payload))(ctx),
    };
  }
  return serving(({ consumers }) => ({ consumers: consumers.map(wrap) }));
}

export function afterDeliveries(
  ids: readonly string[],
  spoil: (ctx: Delivery) => Promise<unknown>
): MatchParts {
  return alterDeliveries(ids, (deliver) => async (ctx) => {
    const result = await deliver(ctx);
    await spoil(ctx);
    return result;
  });
}

export function duringDeliveries(
  ids: readonly string[],
  change: (ctx: Delivery) => Delivery
): MatchParts {
  return alterDeliveries(ids, (deliver) => (ctx) => deliver(change(ctx)));
}

export function withoutDeliveries(...ids: readonly string[]): MatchParts {
  return serving(({ consumers }) => ({
    consumers: consumers.filter(({ id }) => !ids.includes(id)),
  }));
}

export function withoutTakingOverResults(deadline: string): MatchParts {
  return {
    ...serving(({ consumers, mutations }) => ({
      consumers: consumers.filter(({ id }) => id !== deadline),
      mutations: {
        ...mutations,
        synchronizeLiveMatch: {
          ...replicated(mutations, 'synchronizeLiveMatch'),
          run: async () => undefined,
        },
      },
    })),
    client: { ...PRODUCTION_PARTS.client, settleDue: () => null },
  };
}

export function withDeliveryThatFails(besides: string): MatchParts {
  return serving(({ consumers }) => {
    const pattern = present(
      consumers.find(({ id }) => id === besides),
      `the delivery ${besides}`
    );
    const failing: Consumer = {
      ...pattern,
      id: `${besides}-that-fails`,
      handler: async () => {
        throw new Error('this delivery always fails');
      },
    };
    return { consumers: [...consumers, failing] };
  });
}

export function sendingToRooms(
  change: (rooms: Rooms) => Rooms['send']
): MatchParts {
  return {
    ...PRODUCTION_PARTS,
    services: (rooms, games) =>
      PRODUCTION_PARTS.services({ ...rooms, send: change(rooms) }, games),
  };
}

function inRooms(
  change: (module: ServerRoomModule) => ServerRoomModule['decide']
): MatchParts {
  return {
    ...PRODUCTION_PARTS,
    roomModule: (games) => {
      const module = PRODUCTION_PARTS.roomModule(games);
      return { ...module, decide: change(module) };
    },
  };
}

export function roomsHearing(
  change: (command: RoomCommand, game: MatchRoomGame) => RoomCommand
): MatchParts {
  return inRooms(({ decide }) => (state, command, identity) => {
    const game = matchRoomGame(state);
    const heard = game === null ? command : change(command, game);
    return decide(state, heard, identity);
  });
}

export function roomsMaking(
  change: (
    after: MatchRoomGame,
    before: MatchRoomGame,
    command: RoomCommand
  ) => MatchRoomGame
): MatchParts {
  return inRooms(
    ({ decide, reduce, effects }) =>
      (state, command, identity) => {
        const decided = decide(state, command, identity);
        const before = matchRoomGame(state);
        if (!decided.ok || before === null) return decided;
        const after = matchRoomGame(decided.events.reduce(reduce, state));
        const made = after === null ? null : change(after, before, command);
        if (made === null || made === after) return decided;
        const news = MultiplayerGameChanged(made);
        return {
          ok: true,
          events: [news],
          effects: effects.recover(reduce(state, news)),
        };
      }
  );
}

export function roomsKeepingAlarms(): MatchParts {
  return inRooms(({ decide }) => (state, command, identity) => {
    const decided = decide(state, command, identity);
    return decided.ok && decided.effects !== undefined
      ? {
          ...decided,
          effects: decided.effects.filter(
            (effect) => !CancelScheduleEffect.is(effect)
          ),
        }
      : decided;
  });
}

export function roomsTrippingOver(
  isTooMuch: (command: RoomCommand, game: MatchRoomGame) => boolean
): MatchParts {
  return inRooms(({ decide }) => (state, command, identity) => {
    const game = matchRoomGame(state);
    if (game !== null && isTooMuch(command, game))
      throw new TypeError('the room trips over what it was sent');
    return decide(state, command, identity);
  });
}
