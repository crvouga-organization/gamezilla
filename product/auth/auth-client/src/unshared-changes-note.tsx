import {
  createSteadyEffect,
  createSteadySignal,
} from '@platform/clock-client/steady';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  explained,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { useOptionalRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { Alert } from '@platform/ui-semantic-client/semantic-state';
import { Prompt, Surface } from '@platform/ui-semantic-client/semantic-surface';
import type { JSX } from '@solidjs/web';
import { type Accessor, createUniqueId, Show, untrack } from 'solid-js';
import { DiscardFailed } from './sign-out-changes';
import { type ConfirmSignOut, useSignOutIntent } from './sign-out-intent';

type Check =
  | 'checking'
  | 'failed'
  | 'changed'
  | 'discard-failed'
  | 'clear'
  | 'unshared';

function useAccountReview() {
  const intent = useSignOutIntent();
  let confirmAccount: ConfirmSignOut | undefined;
  const changed = () => confirmAccount?.current?.() === false;
  const read = async (beginReview = false): Promise<Check> => {
    try {
      if (beginReview) confirmAccount = intent.prepareConfirmation?.();
      if (changed()) return 'changed';
      const count = await (confirmAccount?.read ?? intent.countUnshared)();
      if (changed()) return 'changed';
      return count > 0 ? 'unshared' : 'clear';
    } catch {
      return changed() ? 'changed' : 'failed';
    }
  };
  return {
    read,
    reset: () => {
      confirmAccount = undefined;
    },
    approve: (discard: boolean) => confirmAccount?.(discard) ?? true,
    failure: (error: unknown): Check | null => {
      if (changed()) return 'changed';
      return error instanceof DiscardFailed ? 'discard-failed' : null;
    },
  };
}

function useSignOutCheck(visible: Accessor<boolean>) {
  const { t } = useLingui();
  const review = useAccountReview();
  const warningId = createUniqueId();
  const [state, setState] = createSteadySignal(
    visible,
    (): Check => 'checking'
  );
  let revision = 0;
  const retry = async () => {
    const request = ++revision;
    setState('checking');
    const result = await review.read(true);
    if (request === revision) setState(result);
  };
  createSteadyEffect(visible, (open) => {
    if (!open) return;
    void untrack(retry);
    return () => {
      revision++;
      review.reset();
    };
  });
  const loss = () => state() === 'unshared';
  const decision = () => {
    const current = state();
    return current === 'clear' || current === 'unshared' ? current : null;
  };
  const reportFailure = (error: unknown, request: number) => {
    if (request !== revision || !visible()) return;
    const result = review.failure(error);
    if (result !== null) setState(result);
  };
  const confirm = async (signOut: () => Promise<void>) => {
    if (!visible() || !decision()) throw explained(t`Sign-out was cancelled.`);
    const request = revision;
    if (!loss()) {
      const latest = await review.read();
      if (request !== revision || !visible())
        throw explained(t`Sign-out was cancelled.`);
      if (latest !== 'clear') {
        setState(latest);
        throw explained(t`Review your changes before signing out.`);
      }
    }
    if (!review.approve(loss())) {
      setState('changed');
      throw explained(t`The account changed. Check again before signing out.`);
    }
    try {
      await signOut();
    } catch (error) {
      reportFailure(error, request);
      throw error;
    }
  };
  return { state, decision, loss, confirm, retry, warningId };
}

type SignOutCheck = ReturnType<typeof useSignOutCheck>;

export function SignOutReview(props: {
  readonly visible: boolean;
  readonly onClose: () => void;
  readonly children: (check: SignOutCheck) => JSX.Element;
}): JSX.Element {
  const { t } = useLingui();
  const check = useSignOutCheck(() => props.visible);
  return (
    <Show
      when={check.decision()}
      keyed
      fallback={
        <Surface
          purpose="decision"
          visible={props.visible}
          title={<Trans>Before signing out</Trans>}
          onClose={props.onClose}
        >
          <Prompt
            outcome="cancel"
            leave={props.onClose}
            label={<Trans>Cancel</Trans>}
          >
            <Show
              when={check.state() !== 'checking'}
              fallback={
                <Narrative purpose="annotation" update="event">
                  <Trans>Checking for unsent changes…</Trans>
                </Narrative>
              }
            >
              <Alert
                severity="warning"
                action={{
                  label: t`Check again`,
                  run: () => void check.retry(),
                }}
              >
                <Narrative
                  purpose="instruction"
                  meaning="warning"
                  update="urgent"
                >
                  {check.state() === 'changed'
                    ? t`The account changed. Check again before signing out.`
                    : check.state() === 'discard-failed'
                      ? t`Couldn't confirm your unsent changes were discarded. You're still signed in. Check again before signing out.`
                      : t`Couldn't check for unsent changes. You're still signed in.`}
                </Narrative>
              </Alert>
            </Show>
          </Prompt>
        </Surface>
      }
    >
      {props.children(check)}
    </Show>
  );
}

export function UnsharedChangesNote(props: {
  readonly check: SignOutCheck;
  readonly onClose: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const router = useOptionalRouter();
  const review = () => {
    props.onClose();
    router?.push('/more/sync');
  };
  return (
    <Show when={props.check.loss()}>
      <Alert
        severity="warning"
        action={{
          label: router ? t`Review sync` : t`Stay signed in`,
          run: review,
          dataSet: { testid: 'sign-out-review-sync' },
        }}
      >
        <Narrative
          purpose="instruction"
          meaning="warning"
          update="urgent"
          id={props.check.warningId}
        >
          <Trans>
            Signing out removes pending changes from this device. Changes
            already sent may still reach your account.
          </Trans>
        </Narrative>
        <Trans>Stay signed in until they sync.</Trans>
      </Alert>
    </Show>
  );
}
