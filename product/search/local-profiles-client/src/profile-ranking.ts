import {
  type ActorDefinition,
  openRemoteActor,
} from '@platform/actor-shared/actor';
import type { Timers } from '@platform/clock-shared/types';
import type { AppModeration } from '@product/moderation-shared/policy';
import { isWritten } from '@product/moderation-shared/stored-text';
import { usernameRuleSnapshot } from '@product/moderation-shared/username-rules';
import type { UserSearchResult } from '@product/user-search-shared/user-search-types';
import {
  completeOrder,
  profileOrder,
  profilesAt,
  type SearchHitRow,
} from './profile-order';

type Names = Pick<SearchHitRow, 'id' | 'username'>;
type Job = {
  rows: readonly Names[];
  query: string;
  rules: readonly string[];
  limit: number | undefined;
};

function profile(value: unknown): value is Names {
  return (
    !!value &&
    typeof value === 'object' &&
    'id' in value &&
    typeof value.id === 'string' &&
    'username' in value &&
    isWritten<'username'>(value.username)
  );
}

function options(value: object) {
  return (
    'limit' in value &&
    (value.limit === undefined ||
      (typeof value.limit === 'number' &&
        Number.isSafeInteger(value.limit) &&
        value.limit > 0)) &&
    'rules' in value &&
    Array.isArray(value.rules) &&
    value.rules.every((rule) => typeof rule === 'string')
  );
}

export const rankingContract: Omit<
  ActorDefinition<Job, Uint32Array>,
  'create'
> = {
  name: 'profile-ranking',
  input: (value): value is Job =>
    !!value &&
    typeof value === 'object' &&
    'query' in value &&
    typeof value.query === 'string' &&
    options(value) &&
    'rows' in value &&
    Array.isArray(value.rows) &&
    value.rows.every(profile),
  output: (value): value is Uint32Array => value instanceof Uint32Array,
};

type Ranking = {
  rows: readonly SearchHitRow[];
  query: string;
  policy: AppModeration;
  limit: number | undefined;
};

type Delivery = {
  timers: Timers | undefined;
  now: (() => number) | undefined;
  done: (order: Uint32Array) => void;
};

function local(job: Ranking, { now, timers, done }: Delivery) {
  if (!timers) {
    done(completeOrder(job.rows, job.query, job.policy, job.limit));
    return;
  }
  const work = profileOrder(job.rows, job.query, job.policy, job.limit);
  const timer = timers.setInterval(() => {
    const start = now?.();
    for (let i = 0; i < 4; i++) {
      const step = work.next();
      if (step.done) {
        timers.clearInterval(timer);
        done(step.value);
        return;
      }
      if (start === undefined || !now || now() - start >= 2) break;
    }
  }, 1);
  return () => timers.clearInterval(timer);
}

export function loadProfileOrder(job: Ranking, delivery: Delivery) {
  const rules = usernameRuleSnapshot(job.policy);
  if (!rules) return local(job, delivery);
  const actor = openRemoteActor(rankingContract);
  if (!actor) return local(job, delivery);
  let active = true;
  let cancel: (() => void) | undefined;
  const rows = job.rows.map(({ id, username }) => ({ id, username }));
  const pending = actor.ask({
    rows,
    query: job.query,
    rules,
    limit: job.limit,
  });
  void pending.then(
    (order) => {
      if (!active) return;
      actor.stop();
      if (
        order.length > rows.length ||
        order.some((index) => index >= rows.length)
      ) {
        cancel = local(job, delivery);
        return;
      }
      delivery.done(order);
    },
    () => {
      actor.stop();
      if (active) cancel = local(job, delivery);
    }
  );
  return () => {
    active = false;
    actor.stop();
    cancel?.();
  };
}

export function loadProfileRanking(
  job: Ranking,
  delivery: Omit<Delivery, 'done'> & {
    done: (results: readonly UserSearchResult[]) => void;
  }
) {
  return loadProfileOrder(job, {
    ...delivery,
    done: (order) => delivery.done(profilesAt(job.rows, order)),
  });
}
