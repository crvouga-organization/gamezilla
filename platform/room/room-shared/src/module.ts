import { hashRoomState } from './hash-room-state';
import type {
  RoomCommandPayload,
  RoomEvent,
  RoomModule,
  RoomState,
} from './types';
import { assertRoomModuleName } from './types';

export type RoomDefinition<
  S extends RoomState = RoomState,
  C extends RoomCommandPayload = RoomCommandPayload,
  E extends RoomEvent = RoomEvent,
  Identity = unknown,
> = Pick<
  RoomModule<S, C, E, Identity>,
  | 'isSingleUseOpening'
  | 'initial'
  | 'decide'
  | 'reduce'
  | 'audience'
  | 'groupedSaves'
> & {
  readonly name: string;
  readonly hash?: (state: S) => string;
  readonly effects?: Partial<RoomModule<S, C, E, Identity>['effects']>;
  readonly connections?: RoomModule<S, C, E, Identity>['connections'];
  readonly live?: RoomModule<S, C, E, Identity>['live'];
};

export function defineRoom<
  S extends RoomState = RoomState,
  C extends RoomCommandPayload = RoomCommandPayload,
  E extends RoomEvent = RoomEvent,
  Identity = unknown,
>(
  definition: RoomDefinition<S, C, E, Identity>
): RoomModule<S, C, E, Identity> {
  const { groupedSaves, connections = {} } = definition;
  return {
    ...(definition.isSingleUseOpening
      ? { isSingleUseOpening: definition.isSingleUseOpening }
      : {}),
    name: assertRoomModuleName(definition.name),
    initial: definition.initial,
    decide: definition.decide,
    reduce: definition.reduce,
    ...(definition.audience === undefined
      ? {}
      : { audience: definition.audience }),
    ...(groupedSaves === undefined ? {} : { groupedSaves }),
    hash: definition.hash ?? hashRoomState,
    effects: {
      recover: definition.effects?.recover ?? (() => []),
      handlers: definition.effects?.handlers ?? [],
    },
    connections,
    ...(definition.live === undefined ? {} : { live: definition.live }),
  };
}
