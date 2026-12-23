import { useClock } from '@platform/clock-client/solid';
import type { Decision } from '@platform/permissions-shared/decision';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import type { StateSubject } from '@platform/ui-semantic-client/semantic-state';
import {
  type DenialView,
  Restriction,
} from '@platform/ui-semantic-client/semantic-state';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo } from 'solid-js';
import { useUnlock } from './unlock';
import {
  denialReasonTitle,
  resetsInLabel,
  unlockCopy,
  unlockCtaLabel,
} from './unlock-copy';
import { unlockCtaRoute } from './unlock-run';
import { useCanEarnMatchedGames } from './use-can';
import { usePermissions } from './use-permissions';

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

function usageRechargeAction(
  decision: Decision,
  canEarn: boolean,
  push: (href: string) => void
): { readonly label: string; readonly run: () => void } | undefined {
  if (decision.reason !== 'quota_exhausted' || !canEarn) return undefined;
  const label = unlockCtaLabel('usage');
  const route = unlockCtaRoute('usage');
  if (label === undefined || route === undefined) return undefined;
  return { label, run: () => push(route) };
}

function useDenialContent(props: {
  readonly decision: Decision;
  readonly subject?: StateSubject | undefined;
  readonly testId?: string | undefined;
}): DenialContent {
  const permissions = usePermissions();
  const unlock = useUnlock();
  const canEarn = useCanEarnMatchedGames();
  const router = useRouter();
  const clock = useClock();
  const entry = createMemo(() => permissions.unlock(props.decision));
  const body = createMemo(() => {
    const copy = unlockCopy(entry()?.bodyKey);
    const resetsAt = props.decision.resetsAtMs;
    if (copy !== undefined) return copy;
    return resetsAt === undefined
      ? undefined
      : resetsInLabel(resetsAt, clock.now());
  });
  const action = createMemo(() => {
    const recharge = usageRechargeAction(props.decision, canEarn(), (href) =>
      router.push(href)
    );
    if (recharge !== undefined) return recharge;
    const label = unlock.label(props.decision);
    if (label === undefined) return undefined;
    return { label, run: () => unlock.run(props.decision) };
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
