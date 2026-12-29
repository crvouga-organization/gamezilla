import { assert } from '@platform/assert-shared/singleton';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { Message } from '@platform/message-shared/message';
import {
  readRoomSocketAttachment,
  writeRoomSocketAttachment,
} from '@platform/room-adapter-durable-object-shared/socket-attachment';
import type { DurableObjectInstance } from '@platform/room-adapter-durable-object-shared/types';
import { InMemoryClientStorage } from '@platform/room-adapter-memory-shared/client-storage';
import { RoomClient } from '@platform/room-client/room-client';
import type { RoomState } from '@platform/room-shared/types';
import { AlarmKv } from './alarm-kv';
import { attachable, whilePairIs } from './dialled-line';
import { type Line, PhoneLink } from './phone-link';
import { untilQuiet } from './quiet';
import {
  type RoomProcess,
  startRoomProcess,
  type WorldModule,
  wasStopped,
} from './room-process';

const START_MS = 1_800_000_000_000;
const TURNS_UNTIL_ACCEPTED = 100;

export type Phone = {
  readonly person: string;
  readonly room: RoomClient<RoomState, Message, Message, string>;
  readonly storage: InMemoryClientStorage;
  readonly link: PhoneLink;
};

async function accepted(line: Line): Promise<void> {
  for (
    let turn = 0;
    turn < TURNS_UNTIL_ACCEPTED && line.tags.length === 0;
    turn += 1
  )
    await Promise.resolve();
}

export class RoomObjectWorld {
  readonly kv = new AlarmKv();
  readonly lines = new Set<Line>();
  readonly failures: unknown[] = [];
  readonly clock;
  private readonly timers;
  private running: RoomProcess | null = null;
  private ids = 0;

  constructor(
    private module: WorldModule,
    private readonly topic: string
  ) {
    assert.nonEmptyString(topic, 'a room object has a topic');
    const { clock, timers } = createHarnessClock({ startMs: START_MS });
    this.clock = clock;
    this.timers = timers;
  }

  private readonly createId = (): string => {
    this.ids += 1;
    return `id-${String(this.ids)}`;
  };

  private readonly track = (doing: unknown): void => {
    Promise.resolve(doing).catch((error: unknown) => {
      if (!wasStopped(error)) this.failures.push(error);
    });
  };

  private awake(): DurableObjectInstance {
    assert.defined(this.kv, 'a room object has its storage');
    this.running ??= startRoomProcess({
      module: this.module,
      kv: this.kv,
      clock: this.clock,
      timers: this.timers,
      createId: this.createId,
      state: {
        acceptWebSocket: (server, tags = []) => {
          for (const line of this.lines)
            if (line.server === server) line.tags.push(...tags);
        },
        getWebSockets: (tag) =>
          [...this.lines]
            .filter(({ tags }) =>
              tag === undefined ? tags.length > 0 : tags.includes(tag)
            )
            .map(({ server }) => server),
        blockConcurrencyWhile: (work) => work(),
        waitUntil: this.track,
      },
    });
    return this.running.object;
  }

  private forget(): void {
    assert.defined(this.kv, 'what is saved outlives the memory');
    this.running?.stop();
    this.running = null;
  }

  settle(): Promise<void> {
    return untilQuiet();
  }

  private address(path: string): string {
    return `https://room.internal/${path}?module=${String(this.module.name)}&topic=${this.topic}`;
  }

  private readonly dial = (phone: PhoneLink): Line => {
    const line: Line = {
      server: attachable(
        () => line,
        () => this.hungUp(line)
      ),
      phone,
      tags: [],
      isOpen: true,
      isDeaf: false,
    };
    this.lines.add(line);
    const address = `${this.address('room')}&roomSchema=${phone.version}`;
    const headers = {
      Upgrade: 'websocket',
      'x-actor-id': phone.person,
      'x-actor-client-id': phone.clientId,
    };
    this.track(
      whilePairIs(line.server, () =>
        this.awake().fetch(new Request(address, { headers }))
      )
    );
    return line;
  };

  private hungUp(line: Line): void {
    line.isOpen = false;
    if (line.isDeaf) return;
    line.phone.lose(line);
    this.track(this.noticeThatTheyAreGone([line]));
  }

  private readonly say = (line: Line, raw: string): void => {
    this.track(
      accepted(line).then(() =>
        this.lines.has(line)
          ? this.awake().webSocketMessage?.(line.server, raw)
          : undefined
      )
    );
  };

  async enter(
    person: string,
    {
      storage = new InMemoryClientStorage(),
      clientId = `${person}-phone`,
      isOldApp = false,
      version = '',
    } = {}
  ): Promise<Phone> {
    const link = new PhoneLink(person, clientId, this.dial, this.say);
    link.isOldApp = isOldApp;
    link.version = version;
    const { topic, module, clock, timers, createId } = this;
    const room = await RoomClient.open({
      topic,
      module,
      storage,
      transport: link,
      effectHandlers: [{ apply: () => true }],
      identity: person,
      clock,
      timers,
      createId,
    });
    await this.settle();
    return { person, room, storage, link };
  }

  leave(...leaving: Phone[]): Promise<void> {
    return this.noticeThatTheyAreGone(leaving.map(({ link }) => link.hangUp()));
  }

  async noticeThatTheyAreGone(gone: readonly (Line | null)[]): Promise<void> {
    const closed = gone.flatMap((line) =>
      line !== null && this.lines.delete(line) ? [line.server] : []
    );
    for (const server of closed) {
      this.track(this.awake().webSocketClose?.(server, 1006, ''));
      await this.settle();
    }
  }

  async breakLine({ link }: Phone): Promise<void> {
    const line = link.hangUp();
    if (line === null || !this.lines.delete(line)) return;
    const reason = new Error('line broke');
    this.track(this.awake().webSocketError?.(line.server, reason));
    await this.settle();
  }

  async reconnect({ link }: Phone): Promise<void> {
    link.connect();
    await this.settle();
  }

  async serve(body: unknown): Promise<Response> {
    const answer = await this.awake().fetch(
      new Request(this.address('room-service'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
    );
    await this.settle();
    return answer;
  }

  async ring(): Promise<void> {
    this.track(this.awake().alarm?.());
    await this.settle();
  }

  async pass(ms: number): Promise<void> {
    this.clock.advance(ms);
    await this.settle();
  }

  async sleep(): Promise<boolean> {
    await this.settle();
    if (this.running?.isBusy() === true) return false;
    this.forget();
    return true;
  }

  async crash(): Promise<void> {
    this.forget();
    const cut = [...this.lines];
    this.lines.clear();
    for (const line of cut) line.phone.lose(line);
    await this.settle();
  }

  release(module: WorldModule): void {
    assert.equals(module.name, this.module.name, 'a room keeps its name');
    this.forget();
    this.module = module;
  }

  forgetNotes(): void {
    for (const { server } of this.lines) {
      const note = readRoomSocketAttachment(server);
      if (note === null) continue;
      const { held: _forgotten, ...rest } = note;
      writeRoomSocketAttachment(server, rest);
    }
  }
}
