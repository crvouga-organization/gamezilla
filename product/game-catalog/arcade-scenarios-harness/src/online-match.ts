import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import type { HarnessClockBundle } from '@platform/clock-shared/harness-clock';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { Message } from '@platform/message-shared/message';
import {
  createFaultRecorder,
  type FaultRecorder,
} from '@platform/test-runtime-shared/fault-sites';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import { gameSides } from '@platform/turn-game-shared/game-rules';
import type { RegisteredSimulation } from '@platform/turn-game-shared/game-simulation';
import { chosen, drawsFrom } from '@product/game-scenarios-harness/draws';
import type { SimulationHarnessGame } from '@product/game-session-harness/harness-game';
import { SimulationAuthority } from '@product/game-session-shared/simulation-authority';
import { FixedStepSimulation } from '@product/game-simulation-shared/simulation-engine';
import {
  RequestSimulationSnapshot,
  SimulationInputRelayed,
  SimulationStateChanged,
  SubmitSimulationInput,
} from '@product/game-simulation-shared/simulation-messages';
import { SimulationReplica } from '@product/game-simulation-shared/simulation-replica';
import { decoded } from './arcade-match';
import type { MatchChoice } from './arcade-words';
import { arcadeInputs, passCountdown, startingPosition } from './arcade-words';
import type { OrderedLine } from './ordered-line';
import { orderedLine } from './ordered-line';

export type OnlineFault = {
  readonly sends?: (message: Message) => Message;
  readonly tells?: (message: Message) => Message | null;
  readonly startsAnew?: boolean;
};

type Doubt = { readonly from: number; readonly to: number };

export type OnlineDevice = {
  readonly name: string;
  readonly side: GameSide | null;
  readonly line: OrderedLine;
  readonly unsettled: Map<number, Doubt>;
  news: Doubt;
  replica: SimulationReplica;
  corrections: number;
  excusedUntil: number;
  frozenUntil: number;
  shownTick: number;
};

export type OnlineRule =
  | 'steering-counts-in-order'
  | 'predictions-come-true'
  | 'time-on-screen-never-runs-back';

type Breach = { readonly claim: string; readonly evidence: string };

export type OnlineMatch = HarnessClockBundle & {
  readonly game: SimulationHarnessGame;
  readonly simulation: RegisteredSimulation;
  readonly fault: OnlineFault;
  readonly faults: FaultRecorder;
  readonly seed: string;
  readonly engine: FixedStepSimulation<unknown, unknown>;
  readonly authority: SimulationAuthority<unknown, unknown>;
  readonly devices: OnlineDevice[];
  readonly told: Map<number, string>;
  readonly taken: Map<string, Map<number, number>>;
  readonly lastTaken: Map<string, number>;
  readonly broken: Map<OnlineRule, Breach>;
  finished: boolean;
};

const EPOCH = 'online';
const FRAME_MS = [1000 / 60, 1000 / 120, 1000 / 30, 1000 / 60, 1000 / 60];
const REMEMBERED_TICKS = 120;
const SELF_HEALING_MS = 2_000;
const COUNTDOWN_LOOK_MS = 50;
const FIRST_NEWS_MS = 500;
const MOST_TIMERS = 100_000;
const NEAR = 1e-6;

function report(
  { broken, clock }: OnlineMatch,
  rule: OnlineRule,
  { claim, evidence }: Breach
): void {
  if (!broken.has(rule))
    broken.set(rule, {
      claim,
      evidence: `${evidence}, ${clock.now().toFixed(1)} ms after the start`,
    });
}

function excuse({ clock }: OnlineMatch, device: OnlineDevice): void {
  device.excusedUntil = clock.now() + SELF_HEALING_MS;
}

function noteArrival(
  match: OnlineMatch,
  { name }: OnlineDevice,
  sequence: number
): void {
  const last = match.lastTaken.get(name) ?? 0;
  if (sequence <= last)
    report(match, 'steering-counts-in-order', {
      claim: 'a new turn carried the number of an earlier one',
      evidence: `${name} steered #${String(sequence)} after the server had taken #${String(last)}`,
    });
}

function send(
  match: OnlineMatch,
  device: OnlineDevice,
  message: Message
): string {
  const { authority, clock, fault } = match;
  const payload = fault.sends?.(message) ?? message;
  const input = SubmitSimulationInput.is(message) ? message.payload : null;
  if (input !== null)
    device.unsettled.set(input.sequence, {
      from: input.tick,
      to: Number.POSITIVE_INFINITY,
    });
  device.line.carry('up', () => {
    const command = { id: 'signal', ts: clock.now(), payload };
    if (SubmitSimulationInput.is(payload))
      noteArrival(match, device, payload.payload.sequence);
    const refusal = authority.receive(command, device.name);
    if (refusal !== null && input !== null)
      device.unsettled.set(input.sequence, {
        from: input.tick,
        to: input.tick,
      });
  });
  return 'sent';
}

function settle(
  { unsettled }: OnlineDevice,
  { sequence, tick }: { readonly sequence: number; readonly tick: number }
): void {
  const from = unsettled.get(sequence)?.from ?? tick;
  if (from === tick) unsettled.delete(sequence);
  else unsettled.set(sequence, { from, to: tick });
}

function hasOwnInputInDoubt({ unsettled, news }: OnlineDevice): boolean {
  return [...unsettled.values()].some(
    ({ from, to }) => from <= news.to && to > news.from
  );
}

function noteCorrections(
  match: OnlineMatch,
  device: OnlineDevice,
  corrections: number
): void {
  const excused =
    match.clock.now() <= device.excusedUntil || hasOwnInputInDoubt(device);
  if (corrections > device.corrections && !excused)
    report(match, 'predictions-come-true', {
      claim: 'a device predicted another game than the server played',
      evidence: `${device.name} had to correct tick ${String(device.news.to)}`,
    });
  device.corrections = corrections;
}

function openReplica(
  match: OnlineMatch,
  device: Pick<OnlineDevice, 'name' | 'side'>
): SimulationReplica {
  const { simulation, clock, seed } = match;
  const own = (): OnlineDevice =>
    present(
      match.devices.find(({ name }) => name === device.name),
      'a device of this match'
    );
  return new SimulationReplica({
    simulation,
    clock,
    watching: () => device.side === null,
    origin: () => ({ seed, bots: [] }),
    send: (message) => send(match, own(), message),
    measure: ({ playbackSnaps }) =>
      noteCorrections(match, own(), playbackSnaps),
  });
}

function drawFrame(match: OnlineMatch, device: OnlineDevice): void {
  const { replica } = device;
  if (match.clock.now() < device.frozenUntil || replica.isStale()) return;
  replica.pump();
  replica.sample();
  const tick = replica.sampledTick() ?? device.shownTick;
  if (tick < device.shownTick - NEAR)
    report(match, 'time-on-screen-never-runs-back', {
      claim: 'a screen went back in time',
      evidence: `${device.name} showed tick ${device.shownTick.toFixed(2)} and then ${tick.toFixed(2)}`,
    });
  device.shownTick = tick;
}

function tell(
  { devices, fault, told }: OnlineMatch,
  message: Message,
  audience?: readonly string[]
): void {
  if (SimulationStateChanged.is(message)) {
    const { tick, state } = message.payload;
    told.set(tick, state);
    told.delete(tick - REMEMBERED_TICKS);
  }
  const news = fault.tells === undefined ? message : fault.tells(message);
  if (news === null) return;
  for (const device of devices)
    if (audience?.includes(device.name) ?? true)
      device.line.carry('down', () => {
        if (SimulationStateChanged.is(news))
          device.news = { from: device.news.to, to: news.payload.tick };
        device.replica.receive(news, EPOCH);
      });
}

function noteTaken(
  { taken, lastTaken, devices }: OnlineMatch,
  message: Message
): void {
  if (!SimulationInputRelayed.is(message)) return;
  const { playerId, sequence, tick } = message.payload;
  const device = devices.find(({ name }) => name === playerId);
  if (device !== undefined) settle(device, { sequence, tick });
  const waiting = taken.get(playerId) ?? new Map<number, number>();
  waiting.set(sequence, tick);
  taken.set(playerId, waiting);
  lastTaken.set(playerId, Math.max(sequence, lastTaken.get(playerId) ?? 0));
}

function noteUsed(
  match: OnlineMatch,
  used: { readonly playerId: string; readonly sequence: number },
  tick: number
): void {
  const { playerId, sequence } = used;
  const waiting = match.taken.get(playerId) ?? new Map<number, number>();
  for (const [earlier, planned] of waiting) {
    if (earlier > sequence) continue;
    waiting.delete(earlier);
    if (earlier < sequence)
      report(match, 'steering-counts-in-order', {
        claim: 'a turn the server took was passed over by a later one',
        evidence: `${playerId} steered #${String(earlier)}, taken for tick ${String(planned)}, and then #${String(sequence)}, which was used at tick ${String(tick)}, so #${String(earlier)} never counted`,
      });
  }
}

type Parts = Pick<OnlineMatch, 'simulation' | 'engine' | 'clock' | 'timers'>;

function openAuthority(
  { simulation, engine, clock, timers }: Parts,
  sides: readonly GameSide[],
  match: () => OnlineMatch
): SimulationAuthority<unknown, unknown> {
  const { codec, parseInput, input, rounds, timing } = simulation;
  return new SimulationAuthority(
    engine,
    {
      epoch: EPOCH,
      controllers: new Map(sides.map((side) => [side, side])),
      codec,
      parseInput,
      ...(input === undefined ? {} : { input }),
      ...(rounds === undefined ? {} : { rounds }),
    },
    {
      clock,
      timers,
      snapshotRate: timing.snapshotRate,
      publish: (message, audience) => tell(match(), message, audience),
      relay: (message) => {
        noteTaken(match(), message);
        tell(match(), message);
      },
      inputProcessed: () => undefined,
      measure: () => undefined,
      onError: (error) => {
        throw error;
      },
    }
  );
}

function join(match: OnlineMatch, side: GameSide | null, seat: number): void {
  const { timers, devices } = match;
  const name = side ?? 'watcher';
  const device: OnlineDevice = {
    name,
    side,
    line: orderedLine(match, drawsFrom(seat + 1), seat),
    unsettled: new Map(),
    news: { from: 0, to: 0 },
    replica: openReplica(match, { name, side }),
    corrections: 0,
    excusedUntil: 0,
    frozenUntil: 0,
    shownTick: 0,
  };
  devices.push(device);
  timers.setInterval(() => drawFrame(match, device), chosen(FRAME_MS, seat));
}

export function openOnlineMatch(
  game: SimulationHarnessGame,
  fault: OnlineFault,
  choice: MatchChoice
): OnlineMatch {
  const { registration } = game.shared;
  const simulation = present(
    registration.simulation,
    'an arcade game registers its simulation'
  );
  const seed = `match-${String(choice.seed)}`;
  const start = startingPosition(game, simulation, choice, seed);
  const engine = new FixedStepSimulation(
    decoded(simulation, start),
    simulation.step,
    { ...simulation.timing, seed }
  );
  const time = createHarnessClock();
  const sides = gameSides(registration.rules);
  const match: OnlineMatch = {
    ...time,
    game,
    simulation,
    fault,
    faults: createFaultRecorder(),
    seed,
    engine,
    authority: openAuthority(
      { ...time, simulation, engine },
      sides,
      () => match
    ),
    devices: [],
    told: new Map(),
    taken: new Map(),
    lastTaken: new Map(),
    broken: new Map(),
    finished: false,
  };
  engine.subscribeTicks((tick, inputs) => {
    for (const input of inputs) noteUsed(match, input, tick);
    match.finished ||= simulation.result(engine.current()) !== null;
  });
  for (const [seat, side] of [...sides, null].entries())
    join(match, side, seat);
  match.authority.publish();
  letTimePass(match, FIRST_NEWS_MS);
  if (choice.underway)
    passCountdown(simulation, {
      current: () => engine.current(),
      tick: () => letTimePass(match, COUNTDOWN_LOOK_MS),
    });
  return match;
}

export function letTimePass({ clock }: OnlineMatch, ms: number): void {
  assert.nonNegative(ms, 'time only passes forward');
  const end = clock.now() + ms;
  for (let fired = 0; fired < MOST_TIMERS; fired += 1) {
    const due = clock.nextDueAt();
    if (due === null || due > end) break;
    clock.set(Math.max(clock.now(), due));
  }
  clock.set(end);
}

export function press(
  { game, simulation }: OnlineMatch,
  { side, replica }: OnlineDevice,
  pick: number
): boolean {
  const position = replica.confirmedPosition();
  if (side === null || position === null) return false;
  const inputs = arcadeInputs(game, simulation, decoded(simulation, position));
  return replica.control(side, chosen(inputs, pick));
}

export function rejoin(match: OnlineMatch, device: OnlineDevice): void {
  excuse(match, device);
  if (match.fault.startsAnew === true)
    device.replica = openReplica(match, device);
  else device.replica.resynchronize();
  send(match, device, RequestSimulationSnapshot({ version: 1 }));
}
