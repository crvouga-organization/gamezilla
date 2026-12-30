import type { LiveRoomPorts } from '@platform/room-shared/runtime';
import type { RoomActor } from '@platform/room-shared/types';
import { isViewingSpaceClient } from '@product/spaces-device-shared/space-presence-client-id';

export type LobbyPorts = Pick<LiveRoomPorts, 'clock' | 'timers' | 'broadcast'>;
type Pair = { from: string; to: string };
const intervals = [31800, 47300, 38400, 62500, 51900] as const;
function choose(ids: readonly string[], round: number): Pair | undefined {
  const count = ids.length;
  const partners = count - 1;
  if (count === 0 || partners === 0) return;
  const i = round % count;
  const distance = 1 + (Math.floor(round / count) % partners);
  const from = ids[i];
  const to = ids[(i + count - distance) % count];
  return from && to ? { from, to } : undefined;
}
function encounterTimer(
  ports: LobbyPorts,
  open: Map<string, string>,
  visit: (pair: Pair, round: number) => void
) {
  let timeout: unknown;
  let round = 0;
  let quietUntil = 0;
  const stop = () => {
    if (timeout !== undefined) ports.timers.clearTimeout(timeout);
    timeout = undefined;
  };
  const deadline = {
    meet() {
      timeout = undefined;
      const pair = choose([...open.keys()], round);
      if (!pair) return;
      quietUntil = ports.clock.now() + (intervals[round % 5] ?? 40000);
      schedule();
      visit(pair, round);
      round += 1;
    },
  };
  function schedule() {
    if (open.size < 2) stop();
    else if (timeout === undefined)
      timeout = ports.timers.setTimeout(
        deadline.meet,
        Math.max(2800, quietUntil - ports.clock.now())
      );
  }
  return {
    stop,
    schedule,
    pause() {
      quietUntil = Math.max(quietUntil, ports.clock.now() + 23500);
      stop();
      schedule();
    },
  };
}
export function lobbyAttendance(
  ports: LobbyPorts,
  visit: (pair: Pair, round: number) => void,
  leave: (id: string) => void
) {
  const open = new Map<string, string>();
  let roster: readonly RoomActor[] = [];
  const timer = encounterTimer(ports, open, visit);
  function remove(id: string) {
    if (open.delete(id)) leave(id);
  }
  function retain(keep: (id: string, client: string) => boolean) {
    for (const [id, client] of open) if (!keep(id, client)) remove(id);
    timer.schedule();
  }
  return {
    presence(actors: readonly RoomActor[]) {
      roster = actors.filter((actor) => isViewingSpaceClient(actor.clientId));
      retain((id, client) =>
        roster.some((actor) => actor.id === id && actor.clientId === client)
      );
    },
    controlsChanged(controller: (id: string) => string | undefined) {
      retain((id, client) => controller(id) === client);
    },
    set(id: string, ready: boolean, device?: string) {
      const actor = roster.find(
        (a) => a.id === id && (device === undefined || a.clientId === device)
      );
      if (!actor) return;
      if (ready) open.set(id, actor.clientId);
      else if (open.get(id) === actor.clientId) remove(id);
      timer.schedule();
    },
    pause: timer.pause,
    audience: () => [...open.keys()],
    has: (id: string, device?: string) =>
      device === undefined ? open.has(id) : open.get(id) === device,
    dispose() {
      timer.stop();
      open.clear();
    },
  };
}
