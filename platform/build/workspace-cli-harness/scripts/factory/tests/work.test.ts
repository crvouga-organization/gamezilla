import { expect, test } from 'bun:test';
import { edits, propose } from '../adapters/agent/agent';
import { prepare, publish, runOnce as run, type WorkPorts } from '../app/work';
import { InvalidProposal } from '../domain/invalid-proposal';
import { parseOutcome } from '../domain/outcome-codec';
import { retry } from '../domain/retry';
import { Unavailable } from '../domain/unavailable';
import { jobKey, type WorkItem } from '../domain/work';

const item: WorkItem = {
  id: '12',
  title: 'Fix',
  body: 'Example',
  ready: true,
  closes: true,
};
const base = 'a'.repeat(40);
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

function fixture() {
  const calls: string[] = [];
  const reports: string[] = [];
  return {
    calls,
    reports,
    paused: () => false,
    existing: () => false,
    withdrawn: () => false,
    label: () => {
      calls.push('label');
    },
    save: () => true,
    queue: (): WorkItem[] => [item],
    review: (): { covered: boolean; owned?: string } => ({ covered: false }),
    get: (): WorkItem => item,
    done: () => {
      calls.push('done');
    },
    triage: (reason: string) => {
      calls.push(reason ? `triage ${reason}` : 'triage');
    },
    open: () => {
      calls.push('open');
      return '42';
    },
  };
}
type Fixture = ReturnType<typeof fixture>;

function ports(worker: WorkPorts['worker'], r: Fixture): WorkPorts {
  return {
    pause: { active: async () => r.paused() },
    source: { revision: async () => base },
    queue: {
      list: async () => r.queue(),
      get: async () => r.get(),
      done: async () => r.done(),
      triage: async (_, reason) => r.triage(reason),
    },
    reviews: {
      snapshot: async () => () => r.review(),
      mark: async () => r.label(),
      open: async () => r.open(),
      withdrawn: async () => r.withdrawn(),
    },
    branches: {
      existing: async () => (r.existing() ? 'saved' : undefined),
      save: async () => (r.save() ? 'saved' : undefined),
    },
    select: (items) => items[0],
    validate: (changes) => {
      if (!changes.length || changes.some((c) => c.path.startsWith('.')))
        throw new InvalidProposal('Invalid changes');
    },
    worker,
    report: (message) => r.reports.push(message),
  };
}
const once = (worker: WorkPorts['worker'], r: Fixture) => run(ports(worker, r));
const fixed = async () => [{ path, content: 'fixed' }];

test('search, inspect and replace exact text before opening one pull request', async () => {
  const repo = fixture();
  const answers = [{ find: 'example' }, { read: path }, { edits: [change] }];
  await once(async (found) => {
    const result = await propose(
      found,
      desk(() => 'hello!'),
      async () => JSON.stringify(answers.shift())
    );
    expect(result).toEqual([{ path, content: 'world!' }]);
    return result;
  }, repo);
  expect(repo.calls).toEqual(['open', 'label', 'done']);
});

test('reject traversal, governance, unread and ambiguous edits', () => {
  for (const target of [
    'product/../secret.ts',
    '.github/workflows/a.ts',
    'platform/build/a.ts',
    path,
  ])
    expect(() =>
      edits([{ ...change, path: target }], new Map(), files)
    ).toThrow();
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

test('a pause or an edited work item stops publication', async () => {
  for (const state of [
    { paused: () => true },
    { get: () => ({ ...item, title: 'updated' }) },
    { get: () => ({ ...item, closes: false }) },
    { get: () => ({ ...item, ready: false }) },
  ]) {
    const repo = fixture();
    await once(async () => {
      Object.assign(repo, state);
      return [{ path, content: 'world' }];
    }, repo);
    expect(repo.calls).toEqual([]);
    expect(repo.reports.at(-1)).toContain('Dropped the result: #12');
  }
});

test('an outage leaves the work item queued (regression: factory-infra-failure-skips-item)', async () => {
  const repo = fixture();
  const outage = async () => {
    throw new Unavailable('503');
  };
  await expect(once(outage, repo)).rejects.toThrow('503');
  expect(repo.calls).toEqual([]);
});

test('work the model cannot solve leaves the queue after one attempt (regression: factory-item-churn) (regression: factory-gave-up-relaunch-loop)', async () => {
  const repo = fixture();
  const lost = (found: WorkItem) =>
    propose(
      found,
      desk(() => ''),
      async () => 'invalid'
    );
  await expect(once(lost, repo)).rejects.toBeInstanceOf(InvalidProposal);
  expect(repo.calls).toEqual(['triage No valid proposal in 35 turns', 'done']);
});

test('a failing objective leaves the queue with its repair and stays open for its owner (regression: factory-slo-relaunch-loop)', async () => {
  const objective = { ...item, closes: false };
  const repo = {
    ...fixture(),
    queue: () => [objective],
    get: () => objective,
  };
  const closes: boolean[] = [];
  await once(async (found) => {
    closes.push(found.closes);
    return fixed();
  }, repo);
  expect(closes).toEqual([false]);
  expect(repo.calls).toEqual(['open', 'label', 'done']);
});

test('a conflicting or withdrawn saved result needs triage and is never overwritten', async () => {
  const never = async () => {
    throw new Error('unexpected inference');
  };
  const foreign = fixture();
  foreign.existing = () => {
    throw new InvalidProposal('foreign branch');
  };
  await expect(once(never, foreign)).rejects.toBeInstanceOf(InvalidProposal);
  expect(foreign.calls).toEqual(['triage foreign branch', 'done']);
  const closed = { ...fixture(), existing: () => true, withdrawn: () => true };
  await expect(once(never, closed)).rejects.toThrow('was closed');
  expect(closed.calls).toEqual([
    'triage A prior pull request was closed',
    'done',
  ]);
});

test('the job key is scoped to the work item text and the trunk revision', () => {
  expect(jobKey(item, 'base')).toMatch(/^[0-9a-f]{24}$/);
  expect(jobKey(item, 'base')).not.toBe(jobKey(item, 'new'));
  expect(jobKey(item, 'base')).not.toBe(
    jobKey({ ...item, title: 'new' }, 'base')
  );
  expect(jobKey(item, 'base')).not.toBe(
    jobKey({ ...item, closes: false }, 'base')
  );
});

for (const failure of ['save', 'open', 'label', 'done']) {
  test(`recover when ${failure} succeeded but the reply was lost`, async () => {
    const seen = { saved: false, open: false, queued: true, tagged: false };
    const count = { proposals: 0, publications: 0 };
    let offline = true;
    const interrupt = (step: string) => {
      if (!offline || step !== failure) return;
      offline = false;
      throw new Unavailable(step);
    };
    const repo: Fixture = {
      ...fixture(),
      queue: () => (seen.queued ? [item] : []),
      existing: () => seen.saved,
      save: () => {
        seen.saved = true;
        interrupt('save');
        return true;
      },
      open: () => {
        count.publications += 1;
        seen.open = true;
        interrupt('open');
        return '42';
      },
      review: () =>
        seen.open ? { covered: true, owned: '42' } : { covered: false },
      label: () => {
        seen.tagged = true;
        interrupt('label');
      },
      done: () => {
        seen.queued = false;
        interrupt('done');
      },
    };
    const work = async () => {
      count.proposals += 1;
      return fixed();
    };
    await expect(once(work, repo)).rejects.toThrow(failure);
    await once(work, repo);
    expect({ ...seen, ...count }).toMatchObject({
      queued: false,
      tagged: true,
      proposals: 1,
      publications: 1,
    });
  });
}

test('retry the interrupted turn without consuming proposal turns', async () => {
  const delays: number[] = [];
  let attempts = 0;
  const answer = await retry(
    async () => {
      attempts += 1;
      if (attempts < 3) throw new Unavailable('offline');
      return 'back';
    },
    async (delay) => {
      delays.push(delay);
    }
  );
  expect(answer).toBe('back');
  expect(delays).toEqual([5000, 20000]);
});

test('the job that runs the model writes nothing, and the publishing job checks the result again', async () => {
  const repo = fixture();
  const good = ports(async () => [{ path, content: 'x' }], repo);
  const outcome = parseOutcome(JSON.stringify(await prepare(good)));
  expect(outcome.kind).toBe('proposal');
  expect(repo.calls).toEqual([]);
  expect(await publish(good, outcome)).toBeUndefined();
  expect(repo.calls).toEqual(['open', 'label', 'done']);
  repo.calls.length = 0;
  const forged = parseOutcome(
    JSON.stringify({
      ...outcome,
      changes: [{ path: '.github/workflows/x.yml', content: 'x' }],
    })
  );
  expect(await publish(good, forged)).toBe('Invalid changes');
  expect(repo.calls).toEqual(['triage Invalid changes', 'done']);
});

test('a monitor rewriting the work item text mid-work does not throw the result away', async () => {
  const repo = fixture();
  const outcome = await prepare(ports(fixed, repo));
  repo.get = () => ({ ...item, body: 'New numbers' });
  expect(await publish(ports(fixed, repo), outcome)).toBeUndefined();
  expect(repo.calls).toEqual(['open', 'label', 'done']);
  repo.calls.length = 0;
  const job = { item, base, key: 'f'.repeat(24) };
  expect(
    await publish(ports(fixed, repo), { kind: 'saved', job })
  ).toBeUndefined();
  expect(repo.calls).toEqual([]);
});

test('a give-up reaches the work item with its reason', async () => {
  const repo = fixture();
  const stuck = ports(async () => {
    throw new InvalidProposal('Checks failed 3 times');
  }, repo);
  const outcome = await prepare(stuck);
  expect(repo.calls).toEqual([]);
  expect(await publish(stuck, outcome)).toBe('Checks failed 3 times');
  expect(repo.calls).toEqual(['triage Checks failed 3 times', 'done']);
});

test('a worker result in an unknown shape is refused', () => {
  const job = { item, base, key: jobKey(item, base) };
  for (const bad of [
    {},
    { kind: 'proposal', job, changes: 'x' },
    { kind: 'proposal', job: { ...job, base: 'main' }, changes: [] },
    { kind: 'proposal', job: { ...job, key: 'key' }, changes: [] },
    { kind: 'triage', job: { ...job, item: { ...item, id: 1 } } },
    { kind: 'triage', job: { ...job, item: { ...item, id: '../1' } } },
    { kind: 'proposal', job, changes: [{ path: 1, content: 'x' }] },
  ])
    expect(() => parseOutcome(JSON.stringify(bad))).toThrow('unknown shape');
  expect(parseOutcome('{"kind":"idle"}')).toEqual({ kind: 'idle' });
});
