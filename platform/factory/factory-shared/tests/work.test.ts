import { expect, test } from 'bun:test';
import { InvalidProposal } from '../src/invalid-proposal';
import { retry } from '../src/retry';
import { Unavailable } from '../src/unavailable';
import { jobKey, type Outcome, type WorkItem } from '../src/work';
import {
  prepare,
  publish,
  runOnce as run,
  type WorkPorts,
} from '../src/work-run';

const item: WorkItem = {
  id: '12',
  title: 'Fix',
  body: 'Example',
  ready: true,
  closes: true,
};
const base = 'a'.repeat(40);
const path = 'product/play/example/tests/a.test.ts';

function fixture() {
  const calls: string[] = [];
  const reports: string[] = [];
  const failures: string[] = [];
  const started: Outcome[] = [];
  return {
    calls,
    reports,
    failures,
    started,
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
      failed: async (_, note) => r.failures.push(note),
      notes: async () => [...r.failures],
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
    started: (outcome) => r.started.push(outcome),
    report: (message) => r.reports.push(message),
  };
}
const once = (worker: WorkPorts['worker'], r: Fixture) => run(ports(worker, r));
const fixed = async () => [{ path, content: 'fixed' }];

test('the changes a worker returns open one pull request', async () => {
  const repo = fixture();
  const seen: WorkItem[] = [];
  await once(async (found) => {
    seen.push(found);
    return fixed();
  }, repo);
  expect(seen).toEqual([item]);
  expect(repo.calls).toEqual(['open', 'label', 'done']);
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

test('work the model cannot solve is tried three times, each time told why the last try failed, then leaves the queue (regression: factory-item-churn) (regression: factory-gave-up-relaunch-loop) (regression: factory-one-failure-needs-a-person)', async () => {
  const repo = fixture();
  const reason = 'No valid proposal in 35 turns';
  const current = () =>
    repo.failures.length ? { ...item, attempt: repo.failures.length } : item;
  repo.queue = () => [current()];
  repo.get = current;
  const told: string[][] = [];
  const lost: WorkPorts['worker'] = async (_, notes) => {
    told.push([...notes]);
    throw new InvalidProposal(reason);
  };
  await once(lost, repo);
  expect(repo.reports.at(-1)).toBe(
    '#12 failed attempt 1 of 3 and stays queued.'
  );
  await once(lost, repo);
  expect(repo.calls).toEqual([]);
  await expect(once(lost, repo)).rejects.toBeInstanceOf(InvalidProposal);
  expect(told).toEqual([[], [reason], [reason, reason]]);
  expect(repo.failures).toEqual([reason, reason, reason]);
  expect(repo.calls).toEqual([`triage ${reason}`, 'done']);
});

test('a worker stopped mid-work leaves a result that counts as a failed attempt (regression: factory-timed-out-work-is-never-counted)', async () => {
  const repo = fixture();
  const killed = ports(async () => {
    throw new Error('killed');
  }, repo);
  await expect(prepare(killed)).rejects.toThrow('killed');
  const [left] = structuredClone(repo.started);
  if (left?.kind !== 'triage') throw new Error('Expected a result');
  expect(left.reason).toBe('The worker was stopped before it finished');
  expect(await publish(killed, left)).toBeUndefined();
  expect(repo.failures).toEqual([left.reason]);
  expect(repo.calls).toEqual([]);
  const kept = { ...fixture(), existing: () => true };
  expect((await prepare(ports(fixed, kept))).kind).toBe('saved');
  expect(kept.started).toEqual([]);
});

test('a long failure reason is kept short enough to store and to read', async () => {
  const repo = fixture();
  const loud = ports(async () => {
    throw new InvalidProposal('x'.repeat(5000));
  }, repo);
  const outcome = await prepare(loud);
  if (outcome.kind !== 'triage') throw new Error('Expected a failure');
  expect(outcome.reason).toHaveLength(1500);
  await publish(loud, outcome);
  expect(repo.failures).toEqual(['x'.repeat(1500)]);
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

test('a withdrawn saved result needs triage at once, a conflicting one is tried again, and neither is overwritten', async () => {
  const never = async () => {
    throw new Error('unexpected inference');
  };
  const foreign = fixture();
  foreign.existing = () => {
    throw new InvalidProposal('foreign branch');
  };
  await once(never, foreign);
  expect(foreign.failures).toEqual(['foreign branch']);
  expect(foreign.calls).toEqual([]);
  const closed = { ...fixture(), existing: () => true, withdrawn: () => true };
  await expect(once(never, closed)).rejects.toThrow('was closed');
  expect(closed.failures).toEqual([]);
  expect(closed.calls).toEqual([
    'triage A prior pull request was closed',
    'done',
  ]);
});

test('the job key is scoped to the work item text and the trunk revision', async () => {
  const key = await jobKey(item, 'base');
  expect(key).toBe('bc9f0bcb9714a49e2e021164');
  expect(key).not.toBe(await jobKey(item, 'new'));
  expect(key).not.toBe(await jobKey({ ...item, title: 'new' }, 'base'));
  expect(key).not.toBe(await jobKey({ ...item, closes: false }, 'base'));
  const again = await jobKey({ ...item, attempt: 1 }, 'base');
  expect(again).not.toBe(key);
  expect(again).not.toBe(await jobKey({ ...item, attempt: 2 }, 'base'));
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
  const outcome = structuredClone(await prepare(good));
  if (outcome.kind !== 'proposal') throw new Error('Expected a proposal');
  expect(repo.calls).toEqual([]);
  expect(await publish(good, outcome)).toBeUndefined();
  expect(repo.calls).toEqual(['open', 'label', 'done']);
  repo.calls.length = 0;
  const forged = {
    ...outcome,
    changes: [{ path: '.github/workflows/x.yml', content: 'x' }],
  };
  expect(await publish(good, forged)).toBeUndefined();
  expect(repo.failures).toEqual(['Invalid changes']);
  expect(repo.calls).toEqual([]);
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

test('a third give-up reaches the work item with its reason', async () => {
  const repo = fixture();
  repo.failures.push('first', 'second');
  const stuck = ports(async () => {
    throw new InvalidProposal('Checks failed 3 times');
  }, repo);
  const outcome = await prepare(stuck);
  expect(repo.calls).toEqual([]);
  expect(await publish(stuck, outcome)).toBe('Checks failed 3 times');
  expect(repo.calls).toEqual(['triage Checks failed 3 times', 'done']);
});
