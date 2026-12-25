import type { RoomActor } from '@platform/room-shared/types';
import type { SpacePerson } from './space-person-view';

export type SpacePresenceFace = {
  readonly actor: RoomActor;
  readonly person: SpacePerson | null;
};
