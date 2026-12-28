import { useClock } from '@platform/clock-client/solid';
import type { Decision } from '@platform/policy-shared/decision';
import type { StateSubject } from '@platform/ui-semantic-client/semantic-state';
import {
  type DenialView,
  Restriction,
} from '@platform/ui-semantic-client/semantic-state';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo } from 'solid-js';
import {
  denialReasonTitle,
  resetsInLabel,
  unlockCopy,
  unlockCtaLabel,
} from './unlock-copy';
import { useUnlockRun } from './unlock-run';
import { useUnlockEntry } from './use-permission-policy';

export type DenialSurfaceProps = {
  readonly decision: Decision;
  readonly subject?: StateSubject | undefined;
  readonly scope?: 'page' | 'task' | undefined;
  /** `data-testid` for spec / harness handles; the CTA is `<testId>-action`. */
  readonly testId?: string;
};

type DenialContent = {
  readonly subject: () => StateSubject;
  readonly title: () => string;
  readonly body: () => string | undefined;
  readonly action: () =>
    | { readonly label: string; readonly run: () => void }
    | undefined;
  readonly dataSet: () => Record<string, string>;
};

function useDenialContent(props: {
  readonly decision: Decision;
  readonly subject?: StateSubject | undefined;
  readonly testId?: string | undefined;
}): DenialContent {
  const unlock = useUnlockEntry();
  const entry = createMemo(() => unlock(props.decision));
  const run = useUnlockRun(() => entry()?.ctaTarget);
  const clock = useClock();
  const body = createMemo(() => {
    const copy = unlockCopy(entry()?.bodyKey);
    const resetsAt = props.decision.resetsAtMs;
    if (copy !== undefined) return copy;
    return resetsAt === undefined
      ? undefined
      : resetsInLabel(resetsAt, clock.now());
  });
  const action = createMemo(() => {
    const label = unlockCtaLabel(entry()?.ctaTarget);
    if (label === undefined) return undefined;
    return { label, run: () => run(props.decision) };
  });
  return {
    subject: () =>
      props.subject ??
      (props.decision.reason === 'quota_exhausted' ? 'quota' : 'permission'),
    title: () =>
      unlockCopy(entry()?.titleKey) ?? denialReasonTitle(props.decision.reason),
    body,
    action,
    dataSet: () => ({
      testid: props.testId ?? 'permission-denial',
      reason: props.decision.reason ?? 'not_granted',
      policyVersion: props.decision.policyVersion,
    }),
  };
}

export function useDenialView(props: {
  readonly decision: Decision;
  readonly subject?: StateSubject | undefined;
  readonly testId?: string | undefined;
}): Accessor<DenialView> {
  const content = useDenialContent(props);
  return createMemo(() => {
    const forward = content.action();
    return {
      subject: content.subject(),
      title: content.title(),
      body: content.body(),
      action:
        forward === undefined
          ? undefined
          : { label: forward.label, onPress: forward.run },
      dataSet: content.dataSet(),
    };
  });
}

/**
 * The one denial / unlock surface (§22.5): renders a `Decision` by resolving
 * its `unlockRef` to config copy and CTA. The only place upsell or sign-in
 * copy renders (with `DenialModal`, its modal form), so a denied sub shows
 * this and nothing of its own.
 */
export function DenialSurface(props: DenialSurfaceProps): JSX.Element {
  const denial = useDenialView(props);
  return <Restriction denial={denial()} scope={props.scope} />;
}
