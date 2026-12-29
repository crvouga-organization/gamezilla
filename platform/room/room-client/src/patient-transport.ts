import { assert } from '@platform/assert-shared/singleton';
import { createReminder, type Reminder } from '@platform/clock-shared/reminder';
import type { Clock, Timers } from '@platform/clock-shared/types';
import { isPlainRecord } from '@platform/message-shared/message';
import { MAX_COMMANDS_PER_FRAME } from '@platform/room-shared/bounds';
import type { ClientTransport } from '@platform/room-shared/transport';
import {
  type ClientToServerWire,
  parseClientToServerWire,
  parseServerToClientWire,
  ROOM_WIRE_KIND,
  type WireCommand,
} from '@platform/room-shared/wire';
import { commandFrames } from './room-client-wire';

export const COMMANDS_WAIT_AT_MOST_MS = 5 * 60_000;
export const COMPANY_KNOWN_WITHIN_MS = 2_000;
export const COMMANDS_WAITING_AT_MOST = MAX_COMMANDS_PER_FRAME / 2;
export const ANSWER_AWAITED_AT_MOST_MS = 2_000;

export type PatientTransportArgs = {
  readonly inner: ClientTransport;
  readonly clientId: string;
  readonly clock: Pick<Clock, 'now'>;
  readonly timers: Timers;
  readonly attention: {
    readonly isForeground: () => boolean;
    readonly subscribe: (heard: (event: string) => void) => () => void;
  };
};

type Company = 'unknown' | 'nobody' | 'somebody';

function commandsIn(
  frame: ClientToServerWire | null
): readonly WireCommand[] | null {
  if (frame?.kind === ROOM_WIRE_KIND.commands) return frame.commands;
  if (frame?.kind !== ROOM_WIRE_KIND.command) return null;
  const { id, ts, payload } = frame;
  return [{ id, ts, payload }];
}

function answeredBy(raw: unknown): readonly string[] {
  const frame = parseServerToClientWire(raw);
  if (frame?.kind === ROOM_WIRE_KIND.rejected) return [frame.commandId];
  if (frame?.kind !== ROOM_WIRE_KIND.committed) return [];
  const { commandId, commands = [] } = frame;
  return [
    ...(commandId === undefined ? [] : [commandId]),
    ...commands.map(({ id }) => id),
  ];
}

function hangUpOnceAnswered(
  { inner, timers }: Pick<PatientTransportArgs, 'inner' | 'timers'>,
  sent: readonly string[]
): void {
  const unanswered = new Set(sent);
  if (unanswered.size === 0) {
    inner.destroy();
    return;
  }
  const hangUp = (): void => {
    reminder.clear();
    stopListening();
    stopWatching();
    inner.destroy();
  };
  const reminder = createReminder(timers, hangUp);
  const stopWatching = inner.onHandlers({ onClose: hangUp });
  const stopListening = inner.subscribe((raw) => {
    for (const id of answeredBy(raw)) unanswered.delete(id);
    if (unanswered.size === 0) hangUp();
  });
  reminder.setIn(ANSWER_AWAITED_AT_MOST_MS);
}

function assertSettled({ isSettled }: { readonly isSettled: boolean }): void {
  assert.ok(isSettled, 'whatever waits is sent after a while');
}

class WaitingCommands {
  private readonly waiting = new Map<string, WireCommand>();
  private readonly reminder: Reminder;
  private company: Company = 'unknown';
  private perFrame = 1;

  constructor(private readonly args: PatientTransportArgs) {
    this.reminder = createReminder(args.timers, () => this.runOutOfPatience());
    assertSettled(this);
  }

  get isSettled(): boolean {
    return this.reminder.isSet() === this.waiting.size > 0;
  }

  send(raw: unknown): void {
    const frame = parseClientToServerWire(raw);
    const commands = commandsIn(frame);
    if (commands === null) {
      if (frame?.kind === ROOM_WIRE_KIND.sync) this.forget();
      this.args.inner.sendJson(raw);
      return;
    }
    if (!this.mayWait() && this.waiting.size === 0) {
      this.args.inner.sendJson(raw);
      return;
    }
    for (const command of commands) this.waiting.set(command.id, command);
    if (!this.mayWait() || this.waiting.size >= COMMANDS_WAITING_AT_MOST)
      this.release();
    else this.remindLater();
    assertSettled(this);
  }

  hear(raw: unknown): void {
    if (!isPlainRecord(raw)) return;
    if (raw['kind'] === ROOM_WIRE_KIND.welcome) {
      const offered = raw['commandsPerFrame'];
      this.perFrame = typeof offered === 'number' ? offered : 1;
      assertSettled(this);
      return;
    }
    if (raw['kind'] !== ROOM_WIRE_KIND.roster) return;
    const frame = parseServerToClientWire(raw);
    if (frame?.kind !== ROOM_WIRE_KIND.roster) return;
    const { clientId } = this.args;
    const accompanied = frame.clients.some((one) => one.clientId !== clientId);
    this.meet(accompanied ? 'somebody' : 'nobody');
  }

  release(): readonly string[] {
    const { inner, clock } = this.args;
    const commands = [...this.waiting.values()];
    this.forget();
    if (!inner.isConnected) return [];
    for (const frame of commandFrames(commands, this.perFrame, clock.now()))
      inner.sendJson(frame);
    return commands.map(({ id }) => id);
  }

  disconnect(): void {
    this.forget();
    this.company = 'unknown';
    assertSettled(this);
  }

  private meet(company: Company): void {
    if (company === this.company) return;
    this.company = company;
    this.reminder.clear();
    if (company === 'somebody') this.release();
    else if (this.waiting.size > 0) this.remindLater();
    assertSettled(this);
  }

  private mayWait(): boolean {
    return this.company !== 'somebody' && this.args.attention.isForeground();
  }

  private remindLater(): void {
    this.reminder.setIn(
      this.company === 'unknown' ? COMPANY_KNOWN_WITHIN_MS : this.patienceLeft()
    );
  }

  private runOutOfPatience(): void {
    assert.positive(this.waiting.size, 'only waiting commands need patience');
    if (this.company === 'unknown') this.company = 'somebody';
    this.release();
  }

  private patienceLeft(): number {
    const [oldest] = this.waiting.values();
    const now = this.args.clock.now();
    const waited = Math.max(0, now - (oldest?.ts ?? now));
    return Math.max(0, COMMANDS_WAIT_AT_MOST_MS - waited);
  }

  private forget(): void {
    this.reminder.clear();
    this.waiting.clear();
  }
}

export function createPatientTransport(
  args: PatientTransportArgs
): ClientTransport {
  const { inner, attention } = args;
  const waiting = new WaitingCommands(args);
  const stopWatching = attention.subscribe((event) => {
    if (event === 'background') waiting.release();
  });
  inner.onHandlers({ onClose: () => waiting.disconnect() });
  return {
    get isConnected() {
      return inner.isConnected;
    },
    connect: () => inner.connect(),
    sendJson: (frame) => waiting.send(frame),
    sendWaiting: () => void waiting.release(),
    subscribe: (handler) =>
      inner.subscribe((raw) => {
        waiting.hear(raw);
        handler(raw);
      }),
    onHandlers: (handlers) => inner.onHandlers(handlers),
    destroy: () => {
      stopWatching();
      hangUpOnceAnswered(args, waiting.release());
    },
    ...(inner.probeLiveness === undefined
      ? {}
      : { probeLiveness: () => inner.probeLiveness?.() }),
    ...(inner.reconnect === undefined
      ? {}
      : { reconnect: () => inner.reconnect?.() }),
  };
}
