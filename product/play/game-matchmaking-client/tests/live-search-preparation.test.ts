import { expect, test } from 'bun:test';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { createControllableLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import type { MutateResult } from '@platform/sync-engine-shared/mutations-types';
import type { ClientEnv } from '@product/app-env-client/client-env';
import { RESERVE_OPPONENT_SEARCH as operation } from '@product/app-root-shared/live-requests';
import { liveSearchPreparation } from '@product/game-matchmaking-client/live-search-preparation';
import {
  type SearchDevice,
  searchActivationLog,
} from '@product/game-matchmaking-client/pending-search-activation';
import { createSearchAdmission } from '@product/game-matchmaking-client/use-search-admission';
import { opponentSearchId } from '@product/game-matchmaking-search-shared/search-config';
import { preparedOpponentSearchMutation as search } from '@product/game-matchmaking-shared/prepared-opponent-search';
import { stopFindingOpponentMutation as stop } from '@product/game-matchmaking-shared/stop-finding-opponent-mutation';

type Port = NonNullable<ClientEnv['directMessages']['liveRequest']>;
type Reply = Awaited<ReturnType<Port['send']>>;
const control = { clientId: 'laptop', token: 'local-proof' };
const requestId = 'original';
const input = {
  requestId,
  spaceControl: control,
  timeControl: '5+0',
  stakes: 'casual',
} as const;
const accepted = { ok: true, mutationId: 'saved' } as const;
const receipt = { ok: true, requestId };
const failure = {
  ok: false,
  requestId,
  code: 'MULTIPLAYER_DEVICE_CONTROL_CHANGED',
  message: 'Use this device before changing the game.',
};
const reply = (results: unknown, status = 200) =>
  ({ kind: 'ok', status, results }) as const;

const decision = {
  allowed: false,
  reason: 'limit_reached',
  remaining: 0,
  limit: 1,
  policyVersion: 'current',
  unlockRef: 'chess:unfinished-multiplayer-games#limit_reached',
};
const refused = {
  ok: false,
  requestId,
  code: decision.reason,
  message: 'Limit reached.',
  meta: { decision },
};

function fixture(kv = new KvImplInMemory()) {
  const sent: { name: string; args: unknown }[] = [];
  const options: Parameters<Port['send']>[2][] = [];
  const state = {
    actor: 'alice',
    device: 'device',
    online: true,
    writable: true,
    granted: true,
    answer: async (): Promise<Reply> => reply(receipt),
    mutate: async (): Promise<MutateResult> => accepted,
  };
  const port: Port = {
    supports: (name) => name === operation && state.granted,
    send(name, args, settings) {
      sent.push({ name, args });
      options.push(settings);
      return state.answer();
    },
  };
  const messages: { liveRequest: Port | undefined } = { liveRequest: port };
  const life = createControllableLifecycle();
  const env: SearchDevice = {
    kv,
    lifecycle: life.lifecycle,
    actor: () => state.actor,
    device: () => state.device,
    connected: () =>
      life.lifecycle.isForeground() &&
      life.lifecycle.isOnline() &&
      state.online,
    mayStart: () => state.writable,
    prepare: () => liveSearchPreparation(messages),
    client: {
      mutate(mutation, args) {
        sent.push({ name: mutation.name, args });
        return state.mutate();
      },
    },
  };
  const admission = createSearchAdmission(env, () => 'stop');
  const journal = searchActivationLog(env);
  const names = () => sent.map((event) => event.name);
  return {
    env,
    life,
    messages,
    port,
    state,
    sent,
    names,
    options,
    journal,
    admission,
  };
}

test.each([
  input,
  { requestId, spaceControl: control, gameId: 'previous', stakes: 'rated' },
  { ...input, spaceId: 'friends' },
])(
  'only the inert preparation travels over the negotiated link for %j',
  async (args) => {
    const f = fixture();
    f.state.mutate = async () => {
      expect(await f.journal.previous()).toBe(
        opponentSearchId('alice', requestId)
      );
      return accepted;
    };
    expect(await f.admission.find(args)).toEqual(accepted);
    expect(f.sent).toEqual([
      { name: operation, args: { ...args, phase: 'prepare' } },
      { name: search.name, args: { ...args, phase: 'activate' } },
    ]);
    expect(f.options[0]?.signal).toBeInstanceOf(AbortSignal);
    expect(f.options[0]?.timeoutMs).toBeGreaterThan(0);
    expect(await f.journal.previous()).toBeUndefined();
  }
);

test.each(['absent', 'unsupported'])(
  'an %s capability preserves ordinary preparation',
  async (reason) => {
    const f = fixture();
    if (reason === 'absent') f.messages.liveRequest = undefined;
    else f.state.granted = false;
    expect(await f.admission.find(input)).toEqual(accepted);
    expect(f.sent).toEqual(
      ['prepare', 'activate'].map((phase) => ({
        name: search.name,
        args: { ...input, phase },
      }))
    );
  }
);

test('the UI receives the same unfinished game decision as a saved mutation', async () => {
  const f = fixture();
  f.state.answer = async () => reply(refused);
  expect(await f.admission.find(input)).toEqual({
    ok: false,
    failures: [
      {
        rule: search.name,
        code: refused.code,
        message: refused.message,
        meta: refused.meta,
      },
    ],
  });
  expect(f.names()).toEqual([operation]);
  expect(await f.journal.previous()).toBeUndefined();
});

test.each<Reply>([
  reply({ ...refused, meta: undefined }),
  reply({ ...refused, meta: { decision, extra: 'ignored' } }),
  reply({ ...refused, meta: { decision: { ...decision, allowed: true } } }),
  reply({ ...refused, meta: { decision: { ...decision, unlockRef: {} } } }),
  reply({ ...refused, code: 'MULTIPLAYER_DEVICE_CONTROL_CHANGED' }),
  { kind: 'http', reason: 'timeout' },
  { kind: 'http', reason: 'closed' },
  { kind: 'http', reason: 'busy' },
  { kind: 'http', reason: 'unavailable' },
  { kind: 'http', reason: 'too_large' },
  { kind: 'revoked', epoch: 2, reason: 'session_revoked' },
  reply(receipt, 401),
  reply(receipt, 201),
  reply(null),
  reply([receipt]),
  reply({ ok: true }),
  reply({ ok: 1, requestId }),
  reply({ ...receipt, requestId: 'older' }),
  reply({ ...receipt, extra: 'ignored' }),
  reply({ ...failure, requestId: 'older' }),
  reply({ ...failure, message: null }),
  reply({ ...failure, extra: true }),
  reply(failure, 400),
])(
  'an unconfirmed response %j never takes over, activates or changes transport',
  async (answer) => {
    const f = fixture();
    f.state.answer = async () => answer;
    await expect(f.admission.find(input)).rejects.toThrow('Could not confirm');
    expect(f.names()).toEqual([operation]);
    expect(await f.journal.previous()).toBeUndefined();
  }
);

test('a failed send never posts the preparation elsewhere', async () => {
  const f = fixture();
  f.state.answer = async () => {
    throw new Error('Socket closed');
  };
  await expect(f.admission.find(input)).rejects.toThrow('Socket closed');
  expect(f.names()).toEqual([operation]);
});

test('a domain refusal retains its code and user-facing message', async () => {
  const f = fixture();
  const hint = { code: 'CHESS_ALREADY_LOOKING', message: 'Already waiting.' };
  f.state.answer = async () => reply({ ...failure, ...hint });
  expect(await f.admission.find(input)).toEqual({
    ok: false,
    failures: [{ ...hint, rule: search.name }],
  });
  expect(f.names()).toEqual([operation]);
});

test('a standalone control refusal is final until a fresh Find with the same settings', async () => {
  const f = fixture();
  f.state.answer = async () => reply(failure);
  expect(await f.admission.find(input)).toEqual({
    ok: false,
    failures: [
      { rule: search.name, code: failure.code, message: failure.message },
    ],
  });
  expect(f.names()).toEqual([operation]);
  expect(await f.journal.previous()).toBeUndefined();
  const fresh = { ...input, requestId: 'fresh' };
  f.state.answer = async () =>
    reply({ ...receipt, requestId: fresh.requestId });
  expect(await f.admission.find(fresh)).toEqual(accepted);
  expect(f.sent).toEqual([
    { name: operation, args: { ...input, phase: 'prepare' } },
    { name: operation, args: { ...fresh, phase: 'prepare' } },
    { name: search.name, args: { ...fresh, phase: 'activate' } },
  ]);
});

test('space preparation cannot take standalone control', async () => {
  const f = fixture();
  f.state.answer = async () => reply(failure);
  expect((await f.admission.find({ ...input, spaceId: 'friends' })).ok).toBe(
    false
  );
  expect(f.names()).toEqual([operation]);
});

type Fixture = ReturnType<typeof fixture>;

const interruptions: Record<string, (f: Fixture) => void> = {
  'changed actor': ({ state }) => {
    state.actor = 'bob';
  },
  'different device': ({ state }) => {
    state.device = 'phone';
  },
  'read-only session': ({ state }) => {
    state.writable = false;
  },
  'disconnected sync': ({ state }) => {
    state.online = false;
  },
  'withdrawn grant': ({ state }) => {
    state.granted = false;
  },
  'dropped link': ({ messages }) => {
    messages.liveRequest = undefined;
  },
  'reconnected link': ({ messages, port }) => {
    messages.liveRequest = { ...port };
  },
};

for (const [condition, interrupt] of Object.entries(interruptions)) {
  test(`a ${condition} blocks activation and takeover after preparation`, async () => {
    for (const result of [receipt, failure]) {
      const f = fixture();
      f.state.answer = async () => {
        interrupt(f);
        return reply(result);
      };
      await expect(f.admission.find(input)).rejects.toThrow(
        'Search interrupted'
      );
      expect(f.names()).toEqual([operation]);
      expect(await f.journal.previous()).toBeUndefined();
    }
  });

  test(`a ${condition} during a fresh Find after refusal prevents activation`, async () => {
    const f = fixture();
    f.state.answer = async () => reply(failure);
    expect((await f.admission.find(input)).ok).toBe(false);
    f.state.answer = async () => {
      interrupt(f);
      return reply({ ...receipt, requestId: 'fresh' });
    };
    await expect(
      f.admission.find({ ...input, requestId: 'fresh' })
    ).rejects.toThrow('Search interrupted');
    expect(f.names()).toEqual([operation, operation]);
    expect(await f.journal.previous()).toBeUndefined();
  });
}

test.each(['Back', 'offline', 'background'])(
  '%s abandons a held request and ignores a late reply',
  async (reason) => {
    const f = fixture();
    const sent = Promise.withResolvers<void>();
    const held = Promise.withResolvers<Reply>();
    const back = new AbortController();
    f.state.answer = () => {
      sent.resolve();
      return held.promise;
    };
    const first = f.admission.find(input, back.signal);
    await sent.promise;
    if (reason === 'Back') back.abort();
    else if (reason === 'offline') {
      f.life.setOnline(false);
      f.life.setOnline(true);
    } else {
      f.life.setForeground(false);
      f.life.setForeground(true);
    }
    await expect(first).rejects.toThrow('Search interrupted');
    expect(f.options[0]?.signal?.aborted).toBe(true);
    expect(f.names()).toEqual([operation]);
    expect(await f.journal.previous()).toBeUndefined();
    f.state.answer = async () => reply({ ok: true, requestId: 'next' });
    expect(await f.admission.find({ ...input, requestId: 'next' })).toEqual(
      accepted
    );
    held.resolve(reply(failure));
    await Promise.resolve();
    expect(f.names()).toEqual([operation, operation, search.name]);
  }
);

test('a disconnected link during journal recovery cannot fall back to a fresh HTTP prepare', async () => {
  const f = fixture();
  const release = await f.journal.arm({
    pendingFind: 'prior',
    requestId: 'stop-prior',
    searchId: opponentSearchId('alice', 'prior'),
    spaceControl: control,
  });
  release();
  f.state.mutate = async () => {
    f.messages.liveRequest = undefined;
    return accepted;
  };
  await expect(f.admission.find(input)).rejects.toThrow('Search interrupted');
  expect(f.names()).toEqual([stop.name]);
});

test('abort before prepare leaves both transports idle', async () => {
  const f = fixture();
  const controller = new AbortController();
  controller.abort();
  await expect(f.admission.find(input, controller.signal)).rejects.toThrow(
    'Search interrupted'
  );
  expect(f.sent).toEqual([]);
});

test('a dropped live link during durable arming leaves the inert request alone', async () => {
  const kv = new KvImplInMemory();
  const f = fixture(kv);
  const tx = kv.tx.bind(kv);
  kv.tx = async (edit) => {
    const result = await tx(edit);
    f.messages.liveRequest = undefined;
    return result;
  };
  await expect(f.admission.find(input)).rejects.toThrow('Search interrupted');
  expect(f.names()).toEqual([operation]);
  expect(await f.journal.previous()).toBeUndefined();
});

test('losing only the preparation link cannot cancel an acknowledged activation', async () => {
  const f = fixture();
  f.state.mutate = async () => {
    f.messages.liveRequest = undefined;
    return accepted;
  };
  expect(await f.admission.find(input)).toEqual(accepted);
  expect(f.names()).toEqual([operation, search.name]);
  expect(await f.journal.previous()).toBeUndefined();
});

test('a stale denial cannot refresh the replacement account', async () => {
  const f = fixture();
  f.state.answer = async () => {
    f.state.actor = 'bob';
    return reply({ ...failure, code: 'CHESS_ALREADY_LOOKING' });
  };
  await expect(f.admission.find(input)).rejects.toThrow('Search interrupted');
  expect(f.names()).toEqual([operation]);
});

test('the preparation port refuses an activation payload', async () => {
  const f = fixture();
  const live = liveSearchPreparation(f.messages);
  if (live === undefined) throw new Error('Expected a negotiated port');
  await expect(live.send({ ...input, phase: 'activate' })).rejects.toThrow(
    'Search interrupted'
  );
  expect(f.sent).toEqual([]);
});

test('a late HTTP control refusal on an older hub cannot activate or take control', async () => {
  const f = fixture();
  f.state.granted = false;
  const started = Promise.withResolvers<void>();
  const held = Promise.withResolvers<MutateResult>();
  f.state.mutate = () => {
    started.resolve();
    return held.promise;
  };
  const pending = f.admission.find(input);
  await started.promise;
  const rejection = {
    ok: false,
    failures: [
      { rule: search.name, code: failure.code, message: failure.message },
    ],
  } as const;
  held.resolve(rejection);
  expect(await pending).toEqual(rejection);
  await f.journal.recover();
  expect(f.sent).toEqual([
    { name: search.name, args: { ...input, phase: 'prepare' } },
  ]);
  expect(await f.journal.previous()).toBeUndefined();
});

test('Back during a held activation retries only the recorded withdrawal even if two replies are lost', async () => {
  const f = fixture();
  const back = new AbortController();
  const started = Promise.withResolvers<void>();
  const held = Promise.withResolvers<MutateResult>();
  const withdrawals: unknown[] = [];
  const ticket = opponentSearchId('alice', requestId);
  const admission = createSearchAdmission(
    {
      ...f.env,
      async withdraw(target) {
        withdrawals.push(target);
        if (withdrawals.length < 3) throw new Error('Lost reply');
        return accepted;
      },
    },
    () => 'stop'
  );
  f.state.mutate = () => {
    started.resolve();
    return held.promise;
  };
  const pending = admission.find(input, back.signal);
  await started.promise;
  expect(await f.journal.previous()).toBe(ticket);
  back.abort();
  await Promise.all([
    admission.withdrawPending(requestId, ticket),
    expect(pending).rejects.toThrow('Search interrupted'),
  ]);
  held.resolve(accepted);
  await f.journal.recover();
  expect(await f.journal.previous()).toBeUndefined();
  expect(f.names()).toEqual([operation, search.name]);
  const target = {
    pendingFind: requestId,
    requestId: 'stop',
    searchId: ticket,
    spaceControl: control,
  };
  expect(withdrawals).toEqual([target, target, target]);
});
