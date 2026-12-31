import { type Deployment, latestDeployment } from './cloudflare-wire.ts';
import { COMMIT_SHA, isRollbackMessage } from './promotion.ts';

function message(d: Deployment) {
  return d.annotations?.['workers/message'] ?? '';
}

export function productionState(history: readonly Deployment[]) {
  const latest = latestDeployment(history);
  if (!latest || latest.versions.length !== 1)
    throw new Error('Unresolved production traffic');
  const released = latestDeployment(
    history.filter(
      (d) => d.versions.length === 1 && COMMIT_SHA.test(message(d))
    )
  );
  if (!released || (latest !== released && !isRollbackMessage(message(latest))))
    throw new Error('Unattributed production traffic');
  const live = latestDeployment(
    history.filter(
      (d) =>
        d.versions.length === 1 &&
        d.versions[0]?.version_id === latest.versions[0]?.version_id &&
        COMMIT_SHA.test(message(d))
    )
  );
  if (!live) throw new Error('Unattributed live version');
  return {
    observed: message(released),
    live: message(live),
    releasedAt: Date.parse(live.created_on),
    contained: latest !== released,
  };
}

export function mobileCommit(lane: string, body: unknown) {
  if (
    !body ||
    typeof body !== 'object' ||
    !('version' in body) ||
    typeof body.version !== 'string' ||
    !body.version.startsWith(lane + '+')
  )
    throw new Error('Unattributed native update');
  const commit = body.version.slice(lane.length + 1);
  if (!COMMIT_SHA.test(commit)) throw new Error('Invalid native release');
  return commit;
}

export function decision(
  state: { observed: string; live: string; contained: boolean },
  changes: readonly string[],
  relevant: (path: string) => boolean
) {
  if (!changes.some(relevant)) return state.contained ? 'contained' : 'current';
  return 'publish';
}
