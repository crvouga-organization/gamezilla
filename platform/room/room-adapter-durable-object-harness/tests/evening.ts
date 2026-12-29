import { assert } from '@platform/assert-shared/singleton';
import type { LogEntry } from '@platform/room-shared/types';
import {
  type Action,
  type Evening,
  PLAYERS,
  PLAYERS_WAIT_MS,
} from './evening-actions';
import type { Line } from './phone-link';
import type { Phone, RoomObjectWorld } from './room-object-world';
import { Played, play, savedLog, twoPhones } from './turns';

export type RoomRules = Parameters<typeof twoPhones>[0];

function movesOf(log: readonly LogEntry[]) {
  const moves = log.flatMap(({ event }) =>
    Played.is(event) ? [event.payload] : []
  );
  return {
    order: moves.map(({ at }) => at),
    names: moves.map(({ note = '' }) => note),
  };
}

class Guests {
  readonly seats: Map<number, Phone>;
  private readonly outOfReach: Line[] = [];
  private played = 0;

  constructor(
    private readonly world: RoomObjectWorld,
    phones: readonly Phone[]
  ) {
    assert.equals(phones.length >= PLAYERS, true, 'a game has its players');
    this.seats = new Map(phones.entries());
  }

  async act(action: Action): Promise<void> {
    const { world, seats } = this;
    switch (action.does) {
      case 'crash':
        return this.crash(action);
      case 'wait':
        return world.pass(action.ms);
      case 'ask':
        return void (await world.serve({ operation: 'read' }));
      case 'room-sleeps':
        return void (await world.sleep());
      case 'everybody-is-cut-off':
        return world.leave(...seats.values());
      case 'room-notices-who-is-gone':
        return world.noticeThatTheyAreGone(this.outOfReach.splice(0, 1));
      default: {
        const phone = seats.get(action.who);
        return phone === undefined ? undefined : this.actBy(phone, action.does);
      }
    }
  }

  private async actBy(phone: Phone, does: string): Promise<void> {
    assert.nonEmptyString(does, 'a guest does something');
    if (does === 'leave') return this.world.leave(phone);
    if (does === 'return') return this.world.reconnect(phone);
    if (does === 'go-deaf') return phone.link.loseWhatComes();
    if (does === 'drop-out') {
      const line = phone.link.walkOutOfReach();
      if (line !== null) this.outOfReach.push(line);
      return;
    }
    this.played += 1;
    const note = `move ${String(this.played)}`;
    return play(this.world, phone, { note, ends: does === 'last-move' });
  }

  private async crash({
    order,
    later,
    isStartedAgain,
  }: Extract<Action, { does: 'crash' }>): Promise<void> {
    const { world, seats } = this;
    const there = new Set([...world.lines].map(({ phone }) => phone.person));
    await world.crash();
    this.outOfReach.splice(0);
    for (const who of order) {
      const phone = seats.get(who);
      if (phone === undefined || !there.delete(phone.person)) continue;
      if (isStartedAgain) await this.startAgain(who, phone);
      else await world.reconnect(phone);
      if (there.size > 0) await world.pass(later);
    }
    await world.pass(PLAYERS_WAIT_MS);
  }

  private async startAgain(who: number, phone: Phone): Promise<void> {
    const { person, storage, room, link } = phone;
    await room.persistence.flush();
    room.close();
    const { isOldApp } = link;
    this.seats.set(who, await this.world.enter(person, { storage, isOldApp }));
  }

  async everybodyReturns(): Promise<void> {
    for (const phone of this.seats.values()) {
      await this.world.leave(phone);
      await this.world.reconnect(phone);
    }
    await this.world.pass(PLAYERS_WAIT_MS);
  }
}

async function openEvening(watching: string, rules: RoomRules) {
  const { world, phones } = await twoPhones(rules);
  const isOldApp = watching === 'old app';
  const watchers =
    watching === 'nobody' ? [] : [await world.enter('eve', { isOldApp })];
  return { world, guests: new Guests(world, [...phones, ...watchers]) };
}

export async function spendEvening(
  { watcher: watching, actions }: Evening,
  rules: RoomRules = {}
) {
  const { world, guests } = await openEvening(watching, rules);
  const { seats } = guests;
  const told = { players: new Set<string>(), watcher: new Set<string>() };
  const listen = () => {
    for (const [seat, { room }] of seats)
      for (const name of movesOf(room.history.read()).names)
        told[seat < PLAYERS ? 'players' : 'watcher'].add(name);
  };
  for (const action of actions) {
    await guests.act(action);
    listen();
  }
  await guests.everybodyReturns();
  const logs = [...seats.values()].map(({ room }) => room.history.read());
  for (const phone of seats.values()) await world.leave(phone);
  const saved = await savedLog(world);
  const { order, names } = movesOf(saved);
  const lostOf = (heard: ReadonlySet<string>) =>
    [...heard].filter((name) => !names.includes(name));
  return {
    lost: { players: lostOf(told.players), watcher: lostOf(told.watcher) },
    order,
    names,
    logs,
    saved,
    failures: world.failures,
  };
}
