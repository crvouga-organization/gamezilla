import { expect, test } from 'bun:test';
import {
  arrayOf,
  isBoolean,
  isSafeInteger,
  isString,
  objectOf,
  optional,
  parseChecked,
} from './checked-shape';
import { edits, propose } from './factory-agent';
import { retryChat, Unavailable } from './factory-availability';
import { assemble, type Components, defaults } from './factory-components';
import { type Factory, InvalidProposal, sweep as run } from './factory-core';
import { checkpoint, eligible, issueLink, task } from './factory-github';
import { inference } from './factory-inference';

const issue = {
  number: 12,
  title: 'Fix',
  body: 'Example',
  state: 'open',
  labels: [{ name: 'agent-ready' }],
};
const path = 'product/play/example/tests/a.test.ts';
const files = new Set([path]);
const change = { path, before: 'hello', after: 'world' };
const desk = (read: () => string) => ({
  files,
  read,
  search: () => [],
  note: () => undefined,
  run: () => '',
  check: () => undefined,
  tidy: <T>(changes: T) => changes,
});
function offline(): never {
  throw new Error('unexpected effect');
}
function isolated(overrides: Partial<Components>): Components {
  return defaults(
    {
      command: offline,
      repository: 'owner/repo',
      inference: {
        protocol: undefined,
        endpoint: undefined,
        model: undefined,
        token: undefined,
      },
      send: offline,
      wait: offline,
      print: offline,
    },
    overrides
  );
}
function fixture() {
  const calls: string[] = [];
  const reports: string[] = [];
  return {
    calls,
    reports,
    paused: () => false,
    existing: () => false,

    label: () => {
      calls.push('label');
    },
    save: () => true,
    queue: () => [issue],
    review: () => ({ covered: false }),
    get: () => issue,
    done: () => {
      calls.push('done');
    },
    triage: () => calls.push('triage'),
    publish: () => {
      calls.push('publish');
      return 42;
    },
  };
}
function sweep(
  base: string,
  work: Factory['work'],
  r: ReturnType<typeof fixture>
) {
  return run({
    paused: () => r.paused(),
    key: checkpoint,
    revision: () => base,
    queue: {
      list: () => r.queue().map(task),
      get: () => task(r.get()),
      done: r.done,
      triage: r.triage,
    },
    reviews: { snapshot: () => r.review, mark: r.label, publish: r.publish },
    storage: {
      existing: () => (r.existing() ? 'saved' : undefined),
      save: () => (r.save() ? 'saved' : undefined),
    },
    select: (tasks) => tasks[0],
    work,
    validate: (changes) => {
      expect(changes.length).toBeGreaterThan(0);
    },
    report: (message) => r.reports.push(message),
  });
}
test('search, inspect and replace exact text before publishing once', async () => {
  const repo = fixture();
  const answers = [{ find: 'example' }, { read: path }, { edits: [change] }];
  await sweep(
    'base',
    async (i) => {
      const result = await propose(
        i,
        desk(() => 'hello!'),
        async () => JSON.stringify(answers.shift())
      );
      expect(result).toEqual([{ path, content: 'world!' }]);
      return result;
    },
    repo
  );
  expect(repo.calls).toEqual(['publish', 'label', 'done']);
});
test('reject traversal, governance, unread and ambiguous edits', () => {
  for (const target of [
    'product/../secret.ts',
    '.github/workflows/a.ts',
    'platform/build/a.ts',
    path,
  ]) {
    expect(() =>
      edits([{ ...change, path: target }], new Map(), files)
    ).toThrow();
  }
  expect(() =>
    edits([change], new Map([[path, 'hello hello']]), files)
  ).toThrow();
  expect(
    edits(
      [{ path: 'docs/example.md', before: '', after: 'test' }],
      new Map(),
      files
    )
  ).toHaveLength(1);
});
test('ignore PRs, blocked issues and work covered by open PRs', () => {
  expect(eligible({ ...issue, pull_request: {} }, [])).toBeFalse();
  expect(
    eligible({ ...issue, labels: [...issue.labels, { name: 'claimed' }] }, [])
  ).toBeFalse();
  expect(
    eligible(issue, [{ body: 'Refs #12', head: { ref: 'other' } }])
  ).toBeFalse();
  expect(
    eligible(issue, [{ body: 'Refs #123', head: { ref: 'other' } }])
  ).toBeTrue();
});
test('a pause or an edited issue stops publication', async () => {
  for (const state of [
    { paused: () => true },
    { get: () => ({ ...issue, title: 'updated' }) },
    {
      get: () => ({
        ...issue,
        labels: [...issue.labels, { name: 'slo-failure' }],
      }),
    },
  ]) {
    const repo = fixture();
    await sweep(
      'base',
      async () => {
        Object.assign(repo, state);
        return [{ path, content: 'world' }];
      },
      repo
    );
    expect(repo.calls).toEqual([]);
    expect(repo.reports.at(-1)).toContain('Dropped the result: #12');
  }
});
test('an outage leaves the issue queued (regression: factory-infra-failure-skips-item)', async () => {
  const repo = fixture();
  const outage = async () => {
    throw new Unavailable('503');
  };
  await expect(sweep('base', outage, repo)).rejects.toThrow('503');
  expect(repo.calls).toEqual([]);
});
test('an issue the model cannot solve leaves the queue after one attempt (regression: factory-item-churn) (regression: factory-gave-up-relaunch-loop)', async () => {
  const repo = fixture();
  await expect(
    sweep(
      'base',
      (i) =>
        propose(
          i,
          desk(() => ''),
          async () => 'invalid'
        ),
      repo
    )
  ).rejects.toBeInstanceOf(InvalidProposal);
  expect(repo.calls).toEqual(['triage', 'done']);
});
test('a failing objective leaves the queue with its repair PR and stays open for Health (regression: factory-slo-relaunch-loop)', async () => {
  const objective = {
    ...issue,
    labels: [{ name: 'agent-ready' }, { name: 'slo-failure' }],
  };
  const repo = {
    ...fixture(),
    queue: () => [objective],
    get: () => objective,
  };
  const closes: boolean[] = [];
  await sweep(
    'base',
    async (i) => {
      closes.push(i.close);
      return [{ path, content: 'fixed' }];
    },
    repo
  );
  expect(closes).toEqual([false]);
  expect(repo.calls).toEqual(['publish', 'label', 'done']);
});
test('a conflicting branch needs triage and cannot be overwritten', async () => {
  const repo = fixture();
  repo.existing = () => {
    throw new InvalidProposal('foreign branch');
  };
  await expect(
    sweep(
      'base',
      async () => {
        throw new Error('unexpected inference');
      },
      repo
    )
  ).rejects.toBeInstanceOf(InvalidProposal);
  expect(repo.calls).toEqual(['triage', 'done']);
});
test('Health owns SLO recovery', () => {
  expect(issueLink(issue)).toBe('Closes');
  expect(issueLink({ ...issue, labels: [{ name: 'slo-failure' }] })).toBe(
    'Refs'
  );
});
test('retry the interrupted turn without consuming proposal turns', async () => {
  const delays: number[] = [];
  let attempts = 0;
  const answer = await retryChat(
    async () => {
      if (++attempts < 3) throw new Unavailable('offline');
      return 'back';
    },
    async (delay) => {
      delays.push(delay);
    }
  );
  expect(answer).toBe('back');
  expect(delays).toEqual([5000, 20000]);
});
test('checkpoint is scoped to the issue input and main commit', () => {
  expect(checkpoint(task(issue), 'base')).not.toBe(
    checkpoint(task(issue), 'new')
  );
  expect(checkpoint(task(issue), 'base')).not.toBe(
    checkpoint(task({ ...issue, title: 'new' }), 'base')
  );
});
for (const failure of ['save', 'publish', 'label', 'done']) {
  test(`recover when ${failure} succeeded but the reply was lost`, async () => {
    let saved = false,
      open = false,
      queued = true,
      proposals = 0,
      publications = 0,
      tagged = false,
      offline = true;
    const interrupt = (step: string) => {
      if (offline && step === failure) {
        offline = false;
        throw new Unavailable(step);
      }
    };
    const repo = {
      ...fixture(),
      queue: () => (queued ? [issue] : []),
      existing: () => saved,
      save: () => {
        saved = true;
        interrupt('save');
        return true;
      },
      publish: () => {
        publications++;
        open = true;
        interrupt('publish');
        return 42;
      },
      review: () => (open ? { covered: true, owned: 42 } : { covered: false }),
      label: () => {
        tagged = true;
        interrupt('label');
      },
      done: () => {
        queued = false;
        interrupt('done');
      },
    };
    const work = async () => {
      proposals++;
      return [{ path, content: 'fixed' }];
    };
    await expect(sweep('base', work, repo)).rejects.toThrow(failure);
    await sweep('base', work, repo);
    expect({ queued, tagged, proposals, publications }).toEqual({
      queued: false,
      tagged: true,
      proposals: 1,
      publications: 1,
    });
  });
}
test('a busy model is waited for, and a long outage leaves the issue to the next sweep', async () => {
  const waits: number[] = [];
  let busy = 4;
  const ask = inference(settings, async () =>
    busy-- > 0
      ? new Response(null, { status: 429 })
      : Response.json({ message: { content: 'back' } })
  );
  const patient = () =>
    retryChat(
      () => ask([]),
      async (delay) => {
        waits.push(delay);
      }
    );
  expect(await patient()).toBe('back');
  expect(waits).toEqual([5000, 20_000, 60_000, 120_000]);
  busy = Number.POSITIVE_INFINITY;
  await expect(patient()).rejects.toBeInstanceOf(Unavailable);
  expect(waits).toHaveLength(9);
});

const endpoint = 'https://example.test/chat';
const settings = {
  protocol: 'ollama',
  endpoint,
  model: 'local',
  token: undefined,
};
for (const protocol of ['chat-completions', 'ollama']) {
  test(`same proposal flow with ${protocol}`, async () => {
    const content = JSON.stringify({
      edits: [{ path: 'docs/example.md', before: '', after: 'fixed' }],
    });
    const ask = inference({ ...settings, protocol }, async (url, request) => {
      expect(url.href).toBe(endpoint);
      expect(request.redirect).toBe('error');
      expect(new Headers(request.headers).has('Authorization')).toBeFalse();
      const body = parseChecked(
        objectOf({
          model: isString,
          stream: isBoolean,
          messages: arrayOf(objectOf({ role: isString })),
          options: optional(objectOf({ num_predict: isSafeInteger })),
          max_tokens: optional(isSafeInteger),
        }),
        String(request.body),
        'inference request'
      );
      expect(body.model).toBe('local');
      expect(body.stream).toBeFalse();
      expect(body.messages[0]?.role).toBe('system');
      expect(
        protocol === 'ollama' ? body.options?.num_predict : body.max_tokens
      ).toBe(8192);
      const message = { content };
      return Response.json(
        protocol === 'ollama' ? { message } : { choices: [{ message }] }
      );
    });
    expect(
      await propose(
        task(issue),
        desk(() => ''),
        ask
      )
    ).toEqual([{ path: 'docs/example.md', content: 'fixed' }]);
  });
}
const demoAnswers = [
  '{"read":"demo.txt"}',
  '{"edits":[{"path":"demo.txt","before":"before","after":"after"}]}',
];
test('replace independent components without GitHub, git, Bun timers or network', async () => {
  const events: string[] = [];
  const selected = { ...task(issue), number: 37 };
  const components = isolated({
    queue: {
      list: async () => [task(issue), selected],
      get: () => selected,
      done: (id) => events.push('done ' + id),
      triage: () => {
        throw new Error('unexpected triage');
      },
    },
    paused: async () => false,
    revision: () => 'v1',
    source: {
      files: async () => new Set(['demo.txt']),
      read: async (path) => (path === 'demo.txt' ? 'before' : 'guide'),
      search: () => [],
    },
    select: (tasks) => tasks.at(-1),
    key: (item) => 'change-' + item.number,
    allow: (path) => path === 'demo.txt',
    retry: async (request) => {
      events.push('retry policy');
      return request();
    },
    infer: async (messages) => demoAnswers[messages.length / 2 - 1] ?? '',
    storage: {
      existing: async () => undefined,
      save: async (job, changes) => {
        expect(changes).toEqual([{ path: 'demo.txt', content: 'after' }]);
        events.push('saved ' + job.key);
        return 'store:101';
      },
    },
    reviews: {
      snapshot: async () => () => ({ covered: false }),
      publish: async (job, reference) => {
        expect(reference).toBe('store:101');
        events.push('review ' + job.key);
        return 99;
      },
      mark: (id) => events.push('marked ' + id),
    },
    report: (message) => events.push(message),
  });
  await run(assemble(components));
  expect(events).toEqual([
    'Processing #37',
    'retry policy',
    'Turn 1: read demo.txt',
    'retry policy',
    'Turn 2: sent 1 edits',
    'saved change-37',
    'review change-37',
    'marked 99',
    'done 37',
  ]);
});
test('a replacement agent still passes through independent validation', async () => {
  const events: string[] = [];
  const item = task(issue);
  const parts = isolated({
    queue: {
      list: () => [item],
      get: () => item,
      triage: () => events.push('triage'),
      done: () => events.push('done'),
    },
    paused: () => false,
    revision: () => 'v1',
    source: { files: () => new Set(), read: () => '', search: () => [] },
    agent: async () => [{ path: 'example', content: 'proposal' }],
    validate: async (changes) => {
      expect(changes[0]?.content).toBe('proposal');
      events.push('validate');
      throw new InvalidProposal('rejected');
    },
    storage: {
      existing: () => undefined,
      save: () => {
        throw new Error('unexpected save');
      },
    },
    reviews: {
      snapshot: () => () => ({ covered: false }),
      publish: () => {
        throw new Error('unexpected publication');
      },
      mark: () => undefined,
    },
    report: () => undefined,
  });
  await expect(run(assemble(parts))).rejects.toThrow('rejected');
  expect(events).toEqual(['validate', 'triage', 'done']);
});
