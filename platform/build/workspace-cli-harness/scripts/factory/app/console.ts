import type { PipelineRun } from '../domain/schedule';
import { ITEM_ID } from '../domain/work';
import type { Clock } from '../ports/host';
import type {
  Backlog,
  Pause,
  Pipelines,
  PullRequestSummary,
  PullRequests,
  Setting,
  Settings,
  Ticket,
} from '../ports/operations';
import {
  type FactoryStatus,
  pauseFactory,
  readStatus,
  resumeFactory,
} from './control';

export type ConsolePorts = {
  readonly pause: Pause;
  readonly requests: PullRequests;
  readonly backlog: Backlog;
  readonly pipelines: Pipelines;
  readonly settings: Settings;
  readonly clock: Pick<Clock, 'now'>;
};
export type ConsoleIdentity = {
  readonly name: string;
  readonly providers: Readonly<Record<string, string>>;
  readonly links: Readonly<Record<string, string>>;
};
type Overview = ConsoleIdentity & {
  readonly fetchedAt: string;
  readonly stale: boolean;
  readonly errors: Readonly<Record<string, string>>;
  readonly status: FactoryStatus | undefined;
  readonly settings: readonly Setting[] | undefined;
  readonly queue: readonly Ticket[] | undefined;
  readonly triage: readonly Ticket[] | undefined;
  readonly requests: readonly PullRequestSummary[] | undefined;
  readonly factoryRuns: readonly PipelineRun[] | undefined;
  readonly runs: readonly PipelineRun[] | undefined;
};
type ActionReply = {
  readonly status: number;
  readonly body: Readonly<Record<string, unknown>>;
};
export type Console = {
  readonly identity: ConsoleIdentity;
  readonly overview: () => Promise<Overview>;
  readonly act: (action: string, input: unknown) => Promise<ActionReply>;
};

const CACHE_MS = 15_000;
const QUEUE_LIMIT = 20;
const TRIAGE_LIMIT = 10;
const FACTORY_RUN_LIMIT = 10;
const RUN_LIMIT = 12;
const SETTING = /^(FACTORY_ENABLED|INFERENCE_)/;

type Shared = {
  readonly now: () => number;
  readonly cacheMs: number;
  readonly errors: Map<string, string>;
};
type Cell<T> = {
  readonly read: () => Promise<T | undefined>;
  readonly drop: () => void;
};

const said = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

function cell<T>(key: string, load: () => Promise<T>, shared: Shared): Cell<T> {
  let hit: { readonly value: T; readonly at: number } | undefined;
  return {
    async read() {
      if (hit && shared.now() - hit.at < shared.cacheMs) return hit.value;
      try {
        const value = await load();
        hit = { value, at: shared.now() };
        shared.errors.delete(key);
        return value;
      } catch (error) {
        shared.errors.set(key, said(error));
        return hit?.value;
      }
    },
    drop() {
      hit = undefined;
    },
  };
}

function cells(ports: ConsolePorts, shared: Shared) {
  return {
    status: cell('status', () => readStatus(ports), shared),
    settings: cell(
      'settings',
      async () =>
        (await ports.settings.list()).filter(({ name }) => SETTING.test(name)),
      shared
    ),
    queue: cell('queue', () => ports.backlog.queued(QUEUE_LIMIT), shared),
    triage: cell('triage', () => ports.backlog.waiting(TRIAGE_LIMIT), shared),
    requests: cell('requests', () => ports.requests.list(), shared),
    factoryRuns: cell(
      'factoryRuns',
      async () =>
        (await ports.pipelines.runs('factory')).slice(0, FACTORY_RUN_LIMIT),
      shared
    ),
    runs: cell('runs', () => ports.pipelines.recent(RUN_LIMIT), shared),
  };
}
type Cells = ReturnType<typeof cells>;

const done = (body: Readonly<Record<string, unknown>>): ActionReply => ({
  status: 200,
  body: { ok: true, ...body },
});
const invalid = (error: string): ActionReply => ({
  status: 400,
  body: { ok: false, error },
});

function idOf(input: Readonly<Record<string, unknown>>): string | undefined {
  const { id, number } = input;
  if (typeof id === 'string' && ITEM_ID.test(id)) return id;
  return typeof number === 'number' &&
    Number.isSafeInteger(number) &&
    number > 0
    ? String(number)
    : undefined;
}

type Handler = (
  input: Readonly<Record<string, unknown>>
) => Promise<ActionReply>;

function withId(
  missing: string,
  run: (id: string) => Promise<string>
): Handler {
  return async (input) => {
    const id = idOf(input);
    return id === undefined
      ? invalid(missing)
      : done({ message: await run(id) });
  };
}

function controlHandlers(ports: ConsolePorts, state: Cells) {
  const at = () => new Date(ports.clock.now()).toISOString();
  const pause: Handler = async (input) => {
    const reason = typeof input['reason'] === 'string' ? input['reason'] : '';
    if (!reason.trim() || reason.trim().length > 200)
      return invalid('A pause reason (1-200 chars) is required.');
    const result = await pauseFactory(ports, {
      reason: reason.trim(),
      disableAutoMerge: input['disableAutoMerge'] !== false,
      except: [],
      at: at(),
    });
    state.status.drop();
    state.requests.drop();
    return done({ result });
  };
  const resume: Handler = async () => {
    const result = await resumeFactory(ports, at());
    state.status.drop();
    return done({ result });
  };
  const dispatch: Handler = async () => {
    await ports.pipelines.start('factory');
    state.factoryRuns.drop();
    return done({ message: 'Run started.' });
  };
  const enable: Handler = async (input) => {
    const enabled = input['enabled'];
    if (typeof enabled !== 'boolean')
      return invalid('A boolean "enabled" is required.');
    await ports.settings.enable(enabled);
    state.settings.drop();
    return done({ enabled });
  };
  return { pause, resume, dispatch, enable };
}

function itemHandlers(ports: ConsolePorts, state: Cells) {
  const request = 'A pull request id is required.';
  const item = 'A work item id is required.';
  return {
    'enable-auto-merge': withId(request, async (id) => {
      await ports.requests.enableAutoMerge(id);
      state.requests.drop();
      state.status.drop();
      return `Auto-merge enabled on #${id}.`;
    }),
    'disable-auto-merge': withId(request, async (id) => {
      await ports.requests.disableAutoMerge(id);
      state.requests.drop();
      state.status.drop();
      return `Auto-merge disabled on #${id}.`;
    }),
    'queue-add': withId(item, async (id) => {
      await ports.backlog.enqueue(id);
      state.queue.drop();
      state.triage.drop();
      return `#${id} is queued for the factory.`;
    }),
    'queue-remove': withId(item, async (id) => {
      await ports.backlog.dequeue(id);
      state.queue.drop();
      return `#${id} removed from the queue.`;
    }),
  };
}

function record(value: unknown): Readonly<Record<string, unknown>> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : {};
}

export function createConsole(
  ports: ConsolePorts,
  identity: ConsoleIdentity,
  cacheMs = CACHE_MS
): Console {
  const shared: Shared = { now: ports.clock.now, cacheMs, errors: new Map() };
  const state = cells(ports, shared);
  const handlers = new Map<string, Handler>(
    Object.entries({
      ...controlHandlers(ports, state),
      ...itemHandlers(ports, state),
    })
  );
  return {
    identity,
    async overview() {
      const [status, settings, queue, triage, requests, factoryRuns, runs] =
        await Promise.all([
          state.status.read(),
          state.settings.read(),
          state.queue.read(),
          state.triage.read(),
          state.requests.read(),
          state.factoryRuns.read(),
          state.runs.read(),
        ]);
      const errors = Object.fromEntries(shared.errors);
      return {
        ...identity,
        fetchedAt: new Date(shared.now()).toISOString(),
        stale: shared.errors.size > 0,
        errors,
        status,
        settings,
        queue,
        triage,
        requests,
        factoryRuns,
        runs,
      };
    },
    async act(action, input) {
      const handler = handlers.get(action);
      if (!handler)
        return { status: 404, body: { ok: false, error: 'Unknown action.' } };
      try {
        return await handler(record(input));
      } catch (error) {
        return { status: 502, body: { ok: false, error: said(error) } };
      }
    },
  };
}
