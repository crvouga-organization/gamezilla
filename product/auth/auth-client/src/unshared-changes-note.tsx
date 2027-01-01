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
import { useSignOutIntent } from './sign-out-intent';

type Check = 'checking' | 'failed' | 'clear' | 'unshared';

function useSignOutCheck(visible: Accessor<boolean>) {
  const { t } = useLingui();
  const intent = useSignOutIntent();
  const warningId = createUniqueId();
  const [state, setState] = createSteadySignal(
    visible,
    (): Check => 'checking'
  );
  let revision = 0;
  let confirmAccount: ((discard: boolean) => boolean) | undefined;
  const read = async (beginReview = false): Promise<Check> => {
    try {
      if (beginReview) confirmAccount = intent.prepareConfirmation?.();
      return (await intent.countUnshared()) > 0 ? 'unshared' : 'clear';
    } catch {
      return 'failed';
    }
  };
  const retry = async () => {
    const request = ++revision;
    setState('checking');
    const result = await read(true);
    if (request === revision) setState(result);
  };
  createSteadyEffect(visible, (open) => {
    if (!open) return;
    void untrack(retry);
    return () => {
      revision++;
      confirmAccount = undefined;
    };
  });
  const loss = () => state() === 'unshared';
  const decision = () => {
    const current = state();
    return current === 'clear' || current === 'unshared' ? current : null;
  };
  const confirm = async (signOut: () => Promise<void>) => {
    if (!visible() || !decision()) throw explained(t`Sign-out was cancelled.`);
    if (!loss()) {
      const request = revision;
      const latest = await read();
      if (request !== revision || !visible())
        throw explained(t`Sign-out was cancelled.`);
      if (latest !== 'clear') {
        setState(latest);
        throw explained(t`Review your changes before signing out.`);
      }
    }
    if (confirmAccount && !confirmAccount(loss())) {
      setState('failed');
      throw explained(t`The account changed. Check again before signing out.`);
    }
    await signOut();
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
              when={check.state() === 'failed'}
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
                  <Trans>
                    Couldn't check for unsent changes. You're still signed in.
                  </Trans>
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
            Changes that haven't synced from this device will be lost if you
            sign out.
          </Trans>
        </Narrative>
        <Trans>Stay signed in until they sync.</Trans>
      </Alert>
    </Show>
  );
}
