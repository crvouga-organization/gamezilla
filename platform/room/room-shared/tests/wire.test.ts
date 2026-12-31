import { describe, expect, test } from 'bun:test';
import {
  MAX_COMMAND_WAIT_MS,
  MAX_COMMANDS_PER_FRAME,
} from '@platform/room-shared/bounds';
import { ROOM_ERROR_TYPE } from '@platform/room-shared/types';
import {
  MAX_WIRE_ID_LENGTH,
  parseClientToServerWire,
  parseServerToClientWire,
  ROOM_WIRE_KIND,
  WIRE_VERSION,
} from '@platform/room-shared/wire';

const entry = {
  seq: 1,
  event: { type: 'cursor-evt/moved', payload: { id: 'a', x: 1, y: 2 } },
  actor: { id: 'a', clientId: 'c1' },
  ts: 5,
};

test('signal frames round-trip typed messages and reject malformed envelopes', () => {
  const input = {
    v: WIRE_VERSION,
    kind: 'signal',
    id: 'signal-1',
    ts: 4,
    payload: entry.event,
  };
  const state = { v: WIRE_VERSION, kind: 'signal', payload: entry.event };
  expect(parseClientToServerWire(input)).toMatchObject(input);
  expect(parseServerToClientWire(state)).toMatchObject(state);
  for (const payload of [null, 'state', { type: 'unqualified', payload: {} }]) {
    expect(parseClientToServerWire({ ...input, payload })).toBeNull();
    expect(parseServerToClientWire({ ...state, payload })).toBeNull();
  }
  expect(parseClientToServerWire({ ...input, id: '' })).toBeNull();
  expect(parseClientToServerWire({ ...input, id: 'system:1' })).toBeNull();
  expect(
    parseClientToServerWire({
      ...input,
      id: 'a'.repeat(MAX_WIRE_ID_LENGTH + 1),
    })
  ).toBeNull();
  expect(
    parseClientToServerWire({
      ...input,
      id: `signal:${'a'.repeat(MAX_WIRE_ID_LENGTH)}`,
    })
  ).toBeNull();
});

describe('client → server wire parsing', () => {
  test('client → server frames round-trip and reject garbage', () => {
    expect(parseClientToServerWire({ v: WIRE_VERSION, kind: 'ping' })).toEqual({
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.ping,
    });
    expect(
      parseClientToServerWire({ v: WIRE_VERSION, kind: 'sync', fromSeq: 3 })
    ).toEqual({ v: WIRE_VERSION, kind: ROOM_WIRE_KIND.sync, fromSeq: 3 });
    expect(
      parseClientToServerWire({ v: WIRE_VERSION, kind: 'sync', fromSeq: 3.7 })
    ).toBeNull();
    expect(
      parseClientToServerWire({
        v: WIRE_VERSION,
        kind: 'sync',
        fromSeq: Number.MAX_SAFE_INTEGER + 1,
      })
    ).toBeNull();
    expect(
      parseClientToServerWire({ v: WIRE_VERSION, kind: 'sync', fromSeq: 1e308 })
    ).toBeNull();
    expect(
      parseClientToServerWire({ v: WIRE_VERSION, kind: 'sync', fromSeq: -1 })
    ).toBeNull();
    const cmd = {
      v: WIRE_VERSION,
      kind: 'command',
      id: 'c',
      ts: 1,
      payload: 'anything',
    };
    expect<unknown>(parseClientToServerWire(cmd)).toEqual(cmd);
    expect(parseClientToServerWire({ v: 2, kind: 'ping' })).toBeNull();
    expect(parseClientToServerWire('nope')).toBeNull();
    expect(
      parseClientToServerWire({ v: WIRE_VERSION, kind: 'other' })
    ).toBeNull();
  });
});

describe('a command that waited on its device', () => {
  const alone = {
    v: WIRE_VERSION,
    kind: 'command',
    id: 'c',
    ts: 1,
    payload: 1,
  };
  const told = (waitedMs: unknown) =>
    parseClientToServerWire({ ...alone, waitedMs });
  const wait = (raw: unknown) => {
    const frame = parseClientToServerWire(raw);
    return frame?.kind === 'commands'
      ? frame.commands.map((command) => command.waitedMs)
      : null;
  };

  test('says for how long, alone and among others', () => {
    expect<unknown>(told(90_000)).toEqual({ ...alone, waitedMs: 90_000 });
    const { v, kind: _kind, ...command } = alone;
    expect(
      wait({
        v,
        kind: 'commands',
        commands: [
          { ...command, waitedMs: 5 },
          { ...command, id: 'd' },
        ],
      })
    ).toEqual([5, undefined]);
  });

  test.each([0, -1, 0.5, Number.NaN, '90000', null])(
    'is taken as fresh when it says %p',
    (waitedMs) => {
      expect<unknown>(told(waitedMs)).toEqual(alone);
    }
  );

  test('is believed for a month at most', () => {
    expect<unknown>(told(Number.MAX_SAFE_INTEGER)).toEqual({
      ...alone,
      waitedMs: MAX_COMMAND_WAIT_MS,
    });
  });
});

describe('several commands in one frame', () => {
  const command = (id: string) => ({ id, ts: 1, payload: 'anything' });
  const frame = (commands: unknown) => ({
    v: WIRE_VERSION,
    kind: 'commands',
    commands,
  });

  test('round-trip in their order, up to the most a frame may hold', () => {
    const most = Array.from({ length: MAX_COMMANDS_PER_FRAME }, (_, index) =>
      command(`c${String(index)}`)
    );
    for (const commands of [[command('c')], most])
      expect<unknown>(parseClientToServerWire(frame(commands))).toEqual(
        frame(commands)
      );
    expect(
      parseClientToServerWire(frame([...most, command('one-more')]))
    ).toBeNull();
  });

  test.each([
    ['nothing', []],
    ['no list', 'c'],
    ['a command twice', [command('c'), command('c')]],
    ['an id the room mints itself', [command('c'), command('presence:1:1')]],
    ['a command without a time', [command('c'), { id: 'd', payload: 1 }]],
    ['something that is no command', [command('c'), null]],
  ])('are ignored as a whole when they hold %s', (_what, commands) => {
    expect(parseClientToServerWire(frame(commands))).toBeNull();
  });

  test('are answered in one frame that says which events belong to which command', () => {
    const answer = {
      v: WIRE_VERSION,
      kind: 'committed',
      commands: [
        { id: 'c', events: 1 },
        { id: 'd', events: 0 },
      ],
      entries: [entry],
    };
    expect<unknown>(parseServerToClientWire(answer)).toEqual(answer);
    for (const commands of [
      [{ id: 'c', events: 2 }],
      [{ id: 'c', events: -1 }],
      [{ id: 'c', events: 0.5 }],
      [{ id: '', events: 1 }],
      'c',
    ])
      expect(parseServerToClientWire({ ...answer, commands })).toBeNull();
  });
});

describe('server → client wire parsing', () => {
  test('server → client frames validate entries, errors, roster', () => {
    const committed = {
      v: WIRE_VERSION,
      kind: 'committed',
      commandId: 'x',
      entries: [entry],
    };
    expect<unknown>(parseServerToClientWire(committed)).toEqual(committed);
    expect<unknown>(
      parseServerToClientWire({ ...committed, commandId: '' })
    ).toEqual({
      v: WIRE_VERSION,
      kind: 'committed',
      entries: [entry],
    });
    expect(
      parseServerToClientWire({
        ...committed,
        entries: [{ ...entry, event: { type: 'no-slash', payload: 1 } }],
      })
    ).toBeNull();
    expect(
      parseServerToClientWire({
        v: WIRE_VERSION,
        kind: 'rejected',
        commandId: 'x',
        error: { type: ROOM_ERROR_TYPE.rateLimited },
      })
    ).not.toBeNull();
    expect(
      parseServerToClientWire({
        v: WIRE_VERSION,
        kind: 'rejected',
        commandId: 'x',
        error: { type: ROOM_ERROR_TYPE.conflict },
      })
    ).toBeNull();
    expect(
      parseServerToClientWire({
        v: WIRE_VERSION,
        kind: 'rejected',
        commandId: 'x',
        error: { type: ROOM_ERROR_TYPE.internal },
      })
    ).not.toBeNull();
  });
});

describe('server → client roster and welcome wire parsing', () => {
  test('server → client roster and welcome frames validate their payloads', () => {
    expect(
      parseServerToClientWire({
        v: WIRE_VERSION,
        kind: 'roster',
        clients: [{ id: 'a', clientId: '' }],
      })
    ).toBeNull();
    expect(
      parseServerToClientWire({
        v: WIRE_VERSION,
        kind: 'welcome',
        fromSeq: 0,
        lastSeq: 1,
        entries: [entry],
      })
    ).not.toBeNull();
    expect(
      parseServerToClientWire({
        v: WIRE_VERSION,
        kind: 'welcome',
        fromSeq: 0,
        lastSeq: 1,
        entries: [{ ...entry, seq: 1.5 }],
      })
    ).toBeNull();
    expect(
      parseServerToClientWire({
        v: WIRE_VERSION,
        kind: 'welcome',
        fromSeq: 0,
        lastSeq: 1e308,
        entries: [entry],
      })
    ).toBeNull();
  });

  test('a welcome says how many commands the room takes at once, and an offer that makes no sense counts as none', () => {
    const welcome = {
      v: WIRE_VERSION,
      kind: 'welcome',
      fromSeq: 0,
      lastSeq: 1,
      entries: [entry],
    };
    expect<unknown>(
      parseServerToClientWire({ ...welcome, commandsPerFrame: 128 })
    ).toEqual({ ...welcome, commandsPerFrame: 128 });
    for (const commandsPerFrame of [0, -1, 1.5, '128', null])
      expect<unknown>(
        parseServerToClientWire({ ...welcome, commandsPerFrame })
      ).toEqual(welcome);
  });
});
