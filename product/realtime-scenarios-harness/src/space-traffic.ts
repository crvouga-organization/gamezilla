import { SpaceDeviceCommand } from '@product/spaces-shared/space-device-control';
import type { Message } from '@platform/message-shared/message';
import type { SpacePlace } from './space-people';

export type SpaceArrival = {
  readonly person: string;
  readonly place: SpacePlace;
  readonly admitted: boolean;
  readonly payload: Message;
};

export type SpaceTraffic = {
  readonly chosen: (commandId: string) => void;
  readonly arrived: (commandId: string, arrival: SpaceArrival) => void;
  readonly authorOf: (commandId: string) => SpaceArrival | null;
  readonly someoneActed: () => void;
  readonly unprompted: () => readonly string[];
};

function kindOf(payload: Message): string {
  return SpaceDeviceCommand.is(payload)
    ? payload.payload.command.type
    : payload.type;
}

export function createSpaceTraffic(): SpaceTraffic {
  const chosen = new Set<string>();
  const arrivals = new Map<string, SpaceArrival>();
  const unprompted: string[] = [];
  return {
    chosen: (commandId) => {
      chosen.add(commandId);
    },
    arrived: (commandId, arrival) => {
      const sentAgain = arrivals.has(commandId);
      arrivals.set(commandId, arrival);
      if (!sentAgain && !chosen.has(commandId))
        unprompted.push(kindOf(arrival.payload));
    },
    authorOf: (commandId) => arrivals.get(commandId) ?? null,
    someoneActed: () => {
      unprompted.length = 0;
    },
    unprompted: () => unprompted,
  };
}
