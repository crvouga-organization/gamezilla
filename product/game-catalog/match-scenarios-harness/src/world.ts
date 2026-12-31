import { present } from '@platform/assert-shared/present';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import type { ServerWithRooms } from '@product/command-server-harness/server-with-rooms';
import {
  comeToRest,
  openServerWithRooms,
} from '@product/command-server-harness/server-with-rooms';
import type { Choice, Opening } from './choices';
import { choiceNamed, gamesOpenedAt } from './choices';
import type { Devices } from './devices';
import { createDevices } from './devices';
import { INVARIANT } from './doubts';
import { MATCH_DATABASES, readFacts } from './facts';
import { truthOf } from './game-ledger';
import { MatchLedger } from './ledger';
import type { Table } from './moves';
import { firstMove, wholeSetup } from './moves';
import type { MatchParts, MatchServices } from './parts';
import type { Person } from './people';
import { deviceNamed, PEOPLE, spaceOf } from './people';
import type { Deed } from './rulings';

export type Beginning = 'apart' | 'waiting' | 'paired' | 'under way' | 'played';

export type MatchArgs = {
  readonly choices: readonly string[];
  readonly opening: Opening;
  readonly begins: Beginning;
};

export type MatchWorld = ServerWithRooms<MatchServices> & {
  readonly begins: Beginning;
  readonly games: TurnGames;
  readonly people: readonly Person[];
  readonly choices: readonly string[];
  readonly opening: Opening;
  readonly devices: Devices;
  readonly ledger: MatchLedger;
  readonly client: MatchParts['client'];
};

export async function advanceWithSearches(
  world: MatchWorld,
  ms: number
): Promise<void> {
  const { ledger, session, devices } = world;
  let remaining = ms;
  const steps = Math.ceil(ms / 10_000);
  for (let i = 0; i < steps; i++) {
    const step = ledger.known().searches.size
      ? Math.min(10_000, remaining)
      : remaining;
    await session.advanceTime(step);
    remaining -= step;
    for (const [person, search] of ledger.known().searches) {
      const now = session.ports.clock.now();
      if (search.expires <= now || search.expires - now > 20_000) continue;
      const device = present(deviceNamed(`${person}-phone`), 'search phone');
      if (devices.isOnline(device))
        devices.command(
          device,
          'renewOpponentSearch',
          { searchId: search.id, spaceId: search.space },
          { kind: 'renew' }
        );
    }
    if (remaining <= 0) break;
    await comeToRest(world);
  }
}

export function findOpponent(
  { devices }: Pick<MatchWorld, 'devices'>,
  deviceId: string,
  choice: string
): void {
  const device = present(deviceNamed(deviceId), `the device ${deviceId}`);
  devices.command(
    device,
    'findChessOpponent',
    { spaceId: spaceOf(device.person), timeControl: choice, stakes: 'rated' },
    { kind: 'find', choice }
  );
}

type Play = {
  readonly name: string;
  readonly deed: Deed;
  readonly more?: Readonly<Record<string, unknown>>;
};

export function play(
  { devices, ledger }: Pick<MatchWorld, 'devices' | 'ledger'>,
  deviceId: string,
  { name, deed, more }: Play
): void {
  const device = present(deviceNamed(deviceId), `the device ${deviceId}`);
  const life = ledger.lives.livesOf(device.person).at(-1);
  if (life === undefined) return;
  const game = truthOf(life).id;
  const place =
    deed.kind === 'sync' && name === 'synchronizeLiveMatch'
      ? {}
      : { spaceId: spaceOf(device.person) };
  devices.command(
    device,
    name,
    { ...place, gameId: game, ...more },
    { kind: 'play', game, deed }
  );
}

export function tableIn({
  games,
  opening,
  ledger,
}: Pick<MatchWorld, 'games' | 'opening' | 'ledger'>): Table {
  return { games, opening, facts: ledger.known() };
}

export function chooseSetup(
  world: Pick<MatchWorld, 'devices' | 'ledger'>,
  deviceId: string,
  setup: string
): void {
  play(world, deviceId, {
    name: 'chooseMultiplayerSetup',
    deed: { kind: 'setup', setup },
    more: { setup },
  });
}

export function moveAt(
  world: Pick<MatchWorld, 'devices' | 'ledger'>,
  deviceId: string,
  action: string,
  movesBehind: number
): void {
  const person = deviceNamed(deviceId)?.person ?? '';
  const life = world.ledger.lives.livesOf(person).at(-1);
  if (life === undefined) return;
  const version = Math.max(0, truthOf(life).version - movesBehind);
  play(world, deviceId, {
    name: 'playMultiplayerMove',
    deed: { kind: 'move', version, action },
    more: { revision: version, uci: action },
  });
}

async function chooseSetups(world: MatchWorld, seats: number): Promise<void> {
  const [life] = world.ledger.lives.all();
  if (life?.choice.play !== 'setup') return;
  const { position } = truthOf(life);
  for (const [pick, person] of PEOPLE.slice(0, seats).entries()) {
    const setup = wholeSetup(world.games, position, pick);
    chooseSetup(world, `${person}-phone`, setup);
    await comeToRest(world);
  }
}

async function makeFirstMoves(world: MatchWorld, seats: number): Promise<void> {
  await chooseSetups(world, seats);
  for (const _ of PEOPLE.slice(0, seats)) {
    const [life] = world.ledger.lives.all();
    const game = life === undefined ? null : truthOf(life);
    if (game === null || game.mover === '' || game.ending !== null) return;
    moveAt(world, `${game.mover}-phone`, firstMove(tableIn(world), game), 0);
    await comeToRest(world);
  }
}

async function agreeToDraw(world: MatchWorld, seats: number): Promise<void> {
  for (const person of PEOPLE.slice(0, seats)) {
    play(world, `${person}-phone`, {
      name: 'offerMultiplayerDraw',
      deed: { kind: 'offer-draw' },
    });
    await comeToRest(world);
  }
}

async function beginAs(
  begins: Beginning,
  world: MatchWorld,
  { id, seats }: Choice
): Promise<void> {
  if (begins !== 'apart')
    for (const person of PEOPLE.slice(
      0,
      begins === 'waiting' ? seats - 1 : seats
    ))
      findOpponent(world, `${person}-phone`, id);
  await comeToRest(world);
  if (begins === 'under way') await makeFirstMoves(world, seats);
  if (begins === 'played') await agreeToDraw(world, seats);
}

function peopleFor(choices: readonly string[]): readonly Person[] {
  const seats = Math.max(...choices.map((id) => choiceNamed(id).seats));
  return PEOPLE.slice(0, seats + 1);
}

export async function openMatchWorld(
  session: Session,
  { choices, opening, begins }: MatchArgs,
  parts: MatchParts
): Promise<MatchWorld> {
  const [first = ''] = choices;
  const choice = choiceNamed(first);
  const games = gamesOpenedAt({ [choice.game]: opening });
  const ledger = new MatchLedger(games, session.ports.clock.now);
  const opened = await openServerWithRooms({
    session,
    databases: MATCH_DATABASES,
    rooms: {
      moduleFor: () => parts.roomModule(games),
      authorize: parts.authorize(games),
      decided: (decision) => ledger.decided(decision),
      emptied: (topic) => ledger.lives.emptied(topic),
      failed: ({ topic, work, error }) =>
        ledger.doubts.raise({
          invariant: INVARIANT.rooms,
          claim: `the room of a matched game fails by itself while it deals with ${work}`,
          evidence: { topic, error: String(error) },
        }),
    },
    witness: async (tx, saver) => {
      const facts = await readFacts(tx);
      return () => ledger.saved(saver, facts);
    },
    partsWith: (rooms) => parts.services(rooms, games),
  });
  const world: MatchWorld = {
    ...opened,
    begins,
    games,
    people: peopleFor(choices),
    choices,
    opening,
    devices: createDevices({ ...opened, ledger }),
    ledger,
    client: parts.client,
  };
  await beginAs(begins, world, choice);
  return world;
}
