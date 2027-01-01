import { useLingui } from '@platform/lingui-solid-client/macro';
import { createSubscriptionSignal } from '@platform/solid-context-client/subscription-signal';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import type { WriteRefusal } from '@platform/sync-engine-client/write-outcome-reads';
import { acknowledgeWriteRejectionMutation } from '@platform/sync-engine-shared/acknowledge-write-rejection';
import { Entry } from '@platform/ui-semantic-client/semantic-collection';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { useRefusedChangeCopy } from '@product/app-env-client/refused-change-copy';
import { isRefusedChangeToldInContext } from '@product/app-env-client/refused-changes-told-in-context';
import { useServerNeed } from '@product/app-env-client/server-need';
import { requestBugReport } from '@product/feedback-client/request-bug-report';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Show } from 'solid-js';
import { createConnectionCause } from './connection-copy';
import { useOfflinePreference } from './offline-preference';
import { SyncScreenView } from './sync-screen-view';
import { useSyncStatus } from './sync-status-context';

type ReviewTask = {
  readonly name: string;
  readonly label: string;
  readonly href: string;
};

const PUZZLE_DRAFT_CHANGES = new Set([
  'createPuzzleContent',
  'savePuzzleContentDraft',
  'choosePuzzleContentDraft',
  'validatePuzzleContentDraft',
  'createPuzzleFromPack',
  'startPuzzlePlaytest',
]);

const PUZZLE_ATTEMPT_CHANGES = new Set([
  'startPuzzleAttempt',
  'restartPuzzleAttempt',
  'changePuzzleAttempt',
  'choosePuzzleContinuation',
  'appendPuzzleInteraction',
  'ratePuzzleAttempt',
]);

function useGameReviewTask(): (name: string) => ReviewTask | undefined {
  const { t } = useLingui();
  const game = (name: string): ReviewTask => ({
    name,
    label: t`Find the game`,
    href: '/search',
  });
  return (name) => {
    if (PUZZLE_DRAFT_CHANGES.has(name)) return game(t`Puzzle draft`);
    if (PUZZLE_ATTEMPT_CHANGES.has(name)) return game(t`Puzzle progress`);
    switch (name) {
      case 'editPuzzlePack':
        return game(t`Puzzle pack`);
      case 'withdrawPuzzleContent':
        return game(t`Published puzzle`);
      case 'completeGameLesson':
      case 'resetGameLessonProgress':
        return game(t`Lesson progress`);
      case 'noteGameSessionSeats':
      case 'synchronizeLiveMatch':
        return {
          name: t`Game session`,
          label: t`Review spaces`,
          href: '/',
        };
    }
    return undefined;
  };
}

function useReviewTask(): (change: WriteRefusal) => ReviewTask | undefined {
  const { t } = useLingui();
  const gameTask = useGameReviewTask();
  return (change) => {
    const game = gameTask(change.mutationName ?? '');
    if (game) return game;
    switch (change.mutationName) {
      case 'updateProfileDetails':
        return {
          name: t`Profile details`,
          label: t`Review profile details`,
          href: '/profile/details',
        };
      case 'updatePrivacySettings':
        return {
          name: t`Social privacy`,
          label: t`Review social privacy`,
          href: '/profile/social-privacy',
        };
      case 'performNotificationAction':
        return {
          name: t`Notification`,
          label: t`Review notifications`,
          href: '/notifications',
        };
      case 'turnOffPush':
        return {
          name: t`Device notifications`,
          label: t`Review settings`,
          href: '/more',
        };
    }
    if (change.code === 'FORBIDDEN')
      return {
        name: t`Check your access`,
        label: t`Check account`,
        href: '/more/account',
      };
    if (change.code === 'SPACE_NOT_FOUND')
      return {
        name: t`Space`,
        label: t`Choose another space`,
        href: '/',
      };
    return undefined;
  };
}

function MarkReviewed(props: {
  readonly mutationId: string;
  readonly expanded: boolean;
}): JSX.Element {
  const { t } = useLingui();
  const client = useMutationClient();
  const [phase, setPhase] = createSignal<'idle' | 'pending' | 'failed'>('idle');
  async function clearReminder(): Promise<void> {
    if (phase() === 'pending') return;
    setPhase('pending');
    try {
      const result = await client.mutate(acknowledgeWriteRejectionMutation, {
        mutationId: props.mutationId,
      });
      if (!result.ok) setPhase('failed');
    } catch {
      setPhase('failed');
    }
  }
  return (
    <Show when={props.expanded}>
      <Entry
        behavior="perform"
        title={
          phase() === 'pending' ? t`Clearing reminder…` : t`Mark as reviewed`
        }
        valueKind="progress"
        description={
          phase() === 'failed'
            ? t`Couldn’t clear this reminder. Try again.`
            : t`Clears this reminder without saving the change.`
        }
        disabled={phase() === 'pending'}
        run={() => void clearReminder()}
      />
    </Show>
  );
}

function ChangeReview(props: {
  readonly changes: readonly WriteRefusal[];
}): JSX.Element {
  const { t } = useLingui();
  const router = useRouter();
  const reviewTask = useReviewTask();
  const copy = useRefusedChangeCopy();
  const [open, setOpen] = createSignal<string | null>(null);
  return (
    <For each={props.changes} keyed={(change) => change.mutationId}>
      {(change) => {
        const task = () => reviewTask(change());
        const expanded = () => open() === change().mutationId;
        return (
          <>
            <Entry
              behavior="disclose"
              title={task()?.name ?? t`Original item unavailable`}
              description={copy.title(null, change().code)}
              expanded={expanded()}
              run={() => setOpen(expanded() ? null : change().mutationId)}
              dataSet={{ testid: Handles.refusedChange }}
            />
            <Show when={expanded()}>
              <Show
                when={task()}
                fallback={<UnidentifiedChange code={change().code} />}
              >
                {(destination) => (
                  <Entry
                    behavior="visit"
                    title={destination().label}
                    description={
                      change().code === 'SPACE_NOT_FOUND'
                        ? t`Check the space is still available before trying again.`
                        : copy.detail(change().code, null)
                    }
                    href={destination().href}
                    navigate={(href) => router.push(href)}
                  />
                )}
              </Show>
            </Show>
            <MarkReviewed
              mutationId={change().mutationId}
              expanded={expanded()}
            />
          </>
        );
      }}
    </For>
  );
}

function UnidentifiedChange(props: { readonly code: string }): JSX.Element {
  const { t } = useLingui();
  return (
    <>
      <Entry
        behavior="read"
        title={t`Return to the screen where you made the change`}
        description={
          props.code === 'VALIDATION_FAILED'
            ? t`Check what you entered, then save the corrected details.`
            : t`Check what was saved before making the change again.`
        }
      />
      <Entry
        behavior="open"
        topic="feedback"
        title={t`Send feedback`}
        description={t`A bug or an idea, sent with a screenshot and debug info`}
        run={() => requestBugReport()}
      />
    </>
  );
}

/** `/more/sync`: wires `SyncScreenView` to the sync engine. */
export function SyncScreen(): JSX.Element {
  const status = useSyncStatus();
  const cause = createConnectionCause();
  const { setOffline } = useOfflinePreference();
  const engine = useSyncEngine();
  const unheard = createSubscriptionSignal(engine.unheardRefusals());
  const changes = createMemo(() =>
    unheard().filter(
      (change) => !isRefusedChangeToldInContext(change.mutationName)
    )
  );
  useServerNeed('sync-screen');
  return (
    <SyncScreenView
      cause={cause()}
      onWorkOnline={() => setOffline(false)}
      status={status()}
      refusedCount={changes().length}
      refusedChanges={<ChangeReview changes={changes()} />}
      onRetry={() => engine.refreshQueries().then(() => engine.getStatus())}
    />
  );
}
