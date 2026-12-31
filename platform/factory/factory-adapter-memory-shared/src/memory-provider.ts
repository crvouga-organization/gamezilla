import type { PullRequest } from '@platform/factory-shared/merge-plan';
import type {
  Backlog,
  MergeQueue,
  Pause,
  PauseRecord,
  Pipelines,
  PullRequests,
  Setting,
  Settings,
  Ticket,
} from '@platform/factory-shared/operations-ports';
import type { PipelineRun } from '@platform/factory-shared/schedule';
import type { Change, Job, WorkItem } from '@platform/factory-shared/work';
import type {
  Branches,
  Reviews,
  WorkQueue,
} from '@platform/factory-shared/work-ports';

const ENABLED = 'FACTORY_ENABLED';

type MemoryRequest = PullRequest & {
  readonly item: string;
  readonly reference: string;
  readonly createdAt: string;
  readonly open: boolean;
  readonly merged: boolean;
};
export type MemoryState = {
  items: WorkItem[];
  triaged: { readonly id: string; readonly reason: string }[];
  failures: { readonly id: string; readonly note: string }[];
  pauses: (PauseRecord & { readonly reason: string })[];
  notes: { readonly id: string; readonly text: string }[];
  saved: Record<string, readonly Change[]>;
  requests: MemoryRequest[];
  marked: string[];
  runs: Record<string, PipelineRun[]>;
  started: { readonly pipeline: string; readonly inputs: object }[];
  settings: Setting[];
  counter: number;
};

export function emptyState(): MemoryState {
  return {
    items: [],
    triaged: [],
    failures: [],
    pauses: [],
    notes: [],
    saved: {},
    requests: [],
    marked: [],
    runs: {},
    started: [],
    settings: [{ name: ENABLED, value: 'true', role: 'enabled' }],
    counter: 0,
  };
}

type Context = {
  readonly state: MemoryState;
  readonly commit: () => void;
  readonly now: () => string;
  readonly pipeline: string;
};

const reference = (job: Job) => `memory/${job.item.id}-${job.key}`;

function ticket(item: WorkItem): Ticket {
  return { id: item.id, title: item.title, url: '', createdAt: '', labels: [] };
}

function replace<T extends { readonly id: string }>(
  rows: T[],
  id: string,
  change: (row: T) => T
): void {
  const at = rows.findIndex((row) => row.id === id);
  const row = rows[at];
  if (row === undefined) throw new Error(`#${id} was not found`);
  rows[at] = change(row);
}

function tracker({ state, commit }: Context) {
  const ready = (id: string, value: boolean) => {
    replace(state.items, id, (item) => ({ ...item, ready: value }));
    commit();
  };
  const queue: WorkQueue = {
    list: async () => state.items.filter((item) => item.ready),
    get: async (id) => {
      const found = state.items.find((item) => item.id === id);
      if (!found) throw new Error(`#${id} was not found`);
      return found;
    },
    done: async (id) => ready(id, false),
    triage: async (id, reason) => {
      state.triaged.push({ id, reason });
      commit();
    },
    failed: async (id, note) => {
      const attempt =
        (state.items.find((item) => item.id === id)?.attempt ?? 0) + 1;
      replace(state.items, id, (item) => ({ ...item, attempt }));
      state.failures.push({ id, note });
      commit();
      return attempt;
    },
    notes: async (id) =>
      state.failures.filter((row) => row.id === id).map(({ note }) => note),
  };
  const waiting = () =>
    state.items.filter(({ id }) => state.triaged.some((row) => row.id === id));
  const backlog: Backlog = {
    queued: async (limit) =>
      state.items
        .filter((item) => item.ready)
        .slice(0, limit)
        .map(ticket),
    waiting: async (limit) => waiting().slice(0, limit).map(ticket),
    enqueue: async (id) => ready(id, true),
    dequeue: async (id) => ready(id, false),
  };
  return { queue, backlog };
}

function pause({ state, commit }: Context): Pause {
  return {
    active: async () => state.pauses.length > 0,
    records: async () =>
      state.pauses.map(({ id, title, url }) => ({ id, title, url })),
    place: async (reason) => {
      state.counter += 1;
      const record = {
        id: String(state.counter),
        title: 'Software factory paused',
        url: `memory://pause/${state.counter}`,
        reason,
      };
      state.pauses.push(record);
      commit();
      return record;
    },
    note: async (id, text) => {
      state.notes.push({ id, text });
      commit();
    },
    lift: async (id) => {
      state.pauses = state.pauses.filter((record) => record.id !== id);
      commit();
    },
  };
}

function branches({ state, commit }: Context): Branches {
  return {
    existing: async (job) =>
      state.saved[reference(job)] === undefined ? undefined : reference(job),
    save: async (job, changes) => {
      state.saved[reference(job)] = changes;
      commit();
      return reference(job);
    },
  };
}

function reviews({ state, commit, now }: Context): Reviews {
  const covering = (item: WorkItem) =>
    state.requests.find((request) => request.open && request.item === item.id);
  return {
    snapshot: async (owners = false) => {
      return (item) => {
        const found = covering(item);
        if (!found) return { covered: false };
        return owners && found.author === 'factory'
          ? { covered: true, owned: found.id }
          : { covered: true };
      };
    },
    withdrawn: async (saved) =>
      state.requests.some(
        (request) =>
          !request.open && !request.merged && request.reference === saved
      ),
    open: async (job, saved) => {
      state.counter += 1;
      const id = String(state.counter);
      state.requests.push({
        id,
        handle: `memory-${id}`,
        title: `Factory change for #${job.item.id}`,
        branch: saved,
        head: `head-${id}`,
        author: 'factory',
        draft: false,
        autoMerge: false,
        held: false,
        integration: 'clean',
        checks: [{ name: 'local', state: 'passed', startedAt: now() }],
        commits: [{ at: now(), fromTrunk: false }],
        item: job.item.id,
        reference: saved,
        createdAt: now(),
        open: true,
        merged: false,
      });
      commit();
      return id;
    },
    mark: async (id) => {
      state.marked.push(id);
      commit();
    },
  };
}

function operations({ state, commit }: Context) {
  const open = () => state.requests.filter((request) => request.open);
  const change = (id: string, patch: Partial<MemoryRequest>) => {
    replace(state.requests, id, (request) => ({ ...request, ...patch }));
    commit();
    return { ok: true } as const;
  };
  const requests: PullRequests = {
    list: async () =>
      open().map(({ id, title, branch, createdAt, autoMerge, author }) => ({
        id,
        title,
        url: `memory://request/${id}`,
        branch,
        createdAt,
        autoMerge,
        author,
      })),
    enableAutoMerge: async (id) => {
      change(id, { autoMerge: true });
    },
    disableAutoMerge: async (id) => {
      change(id, { autoMerge: false });
    },
  };
  const mergeQueue: MergeQueue = {
    open: async () => ({ requests: open(), errors: [] }),
    refresh: async (id) => ({
      requests: open().filter((request) => request.id === id),
      errors: [],
    }),
    merge: async ({ id }) => change(id, { open: false, merged: true }),
    update: async ({ id }) => change(id, { integration: 'clean' }),
    enableAutoMerge: async ({ id }) => change(id, { autoMerge: true }),
    close: async ({ id }) => change(id, { open: false }),
  };
  return { requests, mergeQueue };
}

function pipelines({ state, commit, pipeline: own }: Context): Pipelines {
  return {
    current: async () => {
      const [self] = state.runs[own] ?? [];
      if (!self) throw new Error('No factory run is in progress');
      return self;
    },
    runs: async (pipeline) => state.runs[pipeline] ?? [],
    recent: async (limit) =>
      Object.values(state.runs)
        .flat()
        .toSorted((a, b) => b.id - a.id)
        .slice(0, limit),
    start: async (pipeline, inputs = {}) => {
      state.started.push({ pipeline, inputs });
      commit();
    },
  };
}

function settings({ state, commit }: Context): Settings {
  return {
    list: async () => state.settings,
    enable: async (enabled) => {
      state.settings = [
        ...state.settings.filter(({ name }) => name !== ENABLED),
        { name: ENABLED, value: String(enabled), role: 'enabled' },
      ];
      commit();
    },
  };
}

export function memoryProvider(
  state: MemoryState = emptyState(),
  commit: () => void = () => undefined,
  now: () => string = () => new Date(0).toISOString(),
  pipeline = 'factory'
) {
  const context = { state, commit, now, pipeline };
  return {
    name: 'memory',
    links: {},
    state,
    tracker: () => tracker(context),
    pause: () => pause(context),
    host: () => ({
      branches: branches(context),
      reviews: reviews(context),
      ...operations(context),
    }),
    pipelines: () => pipelines(context),
    settings: () => settings(context),
  };
}
