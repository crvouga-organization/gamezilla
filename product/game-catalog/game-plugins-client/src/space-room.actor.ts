import { spaceRoomActorEntry } from '@product/spaces-client/space-room-worker';
import { gameRegistry } from './game-registry';

export default spaceRoomActorEntry(gameRegistry);
