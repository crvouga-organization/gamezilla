import { useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect, createSteadySignal } from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import type { SyncEngineApi } from '@platform/sync-engine-client/sync-engine-context';
import { Failure } from '@platform/ui-semantic-client/semantic-state';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, createSignal } from 'solid-js';

const WAIT_MS = 10_000;
type Issue = 'offline' | 'unavailable' | 'failed';
export type DailyPuzzleSource = Pick<SyncEngineApi, 'status' | 'refreshQueries'>;

export function useOpeningTimeout(waiting: Accessor<number | string | null>) {
  const timers = useTimers();
  const [expired, setExpired] = createSignal(false);
  createSteadyEffect(waiting, (target) => {
    setExpired(false);
    if (target === null) return;
    const timer = timers.setTimeout(() => setExpired(true), WAIT_MS);
    return () => timers.clearTimeout(timer);
  });
  return expired;
}

/** A slow answer can still arrive after we offer a retry. */
export function useDailyPuzzleLoading(
  sync: DailyPuzzleSource,
  waitingFor: Accessor<number | string | null>,
  pending: Accessor<boolean>
) {
  const [attempt, retry] = createSteadySignal(
    () => [waitingFor(), sync.status().online],
    () => 0
  );
  const [refresh, setRefresh] = createSignal<'idle' | 'pending' | 'failed'>('idle');
  createSteadyEffect(attempt, (count) => {
    if (count === 0) {
      setRefresh('idle');
      return;
    }
    let live = true;
    setRefresh('pending');
    void sync.refreshQueries().then(
      () => {
        if (live) setRefresh('idle');
      },
      () => {
        if (live) setRefresh('failed');
      }
    );
    return () => {
      live = false;
    };
  });
  const expired = useOpeningTimeout(() => {
    const target = waitingFor();
    if (target === null || !sync.status().online) return null;
    return refresh() === 'pending' || pending() ? `${target}/${attempt()}` : null;
  });
  const issue = createMemo((): Issue | null => {
    if (waitingFor() === null) return null;
    if (!sync.status().online) return 'offline';
    if (expired() || refresh() === 'failed') return 'failed';
    if (refresh() === 'pending') return null;
    if (sync.status().lastError !== null) return 'failed';
    return pending() ? null : 'unavailable';
  });
  return { issue, retry: () => retry((value) => value + 1) };
}

export function DailyPuzzleProblem(props: {
  readonly issue: Issue;
  readonly onRetry: () => void;
  readonly onArchive: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const title = () => {
    switch (props.issue) {
      case 'offline':
        return t`Connect to open this puzzle`;
      case 'unavailable':
        return t`This daily puzzle is unavailable`;
      case 'failed':
        return t`This daily puzzle couldn’t load`;
    }
  };
  return (
    <Failure
      scope="section"
      cause={props.issue === 'offline' ? 'offline' : 'failure'}
      title={title()}
      body={
        props.issue === 'offline'
          ? t`This puzzle hasn’t been saved on this device.`
          : t`Try again or choose another day in the archive.`
      }
      retry={{
        onClick: props.onRetry,
        dataSet: { testid: 'daily-puzzle-retry' },
      }}
      secondary={{
        label: t`Daily Puzzle Archive`,
        onClick: props.onArchive,
      }}
      dataSet={{ testid: `daily-puzzle-${props.issue}` }}
    />
  );
}
