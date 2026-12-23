import type { Decision } from '@platform/permissions-shared/decision';
import type {
  DenialView,
  StateSubject,
} from '@platform/ui-semantic-client/semantic-state';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { useDenialView } from './denial-surface';

export type DecisionGateProps = {
  readonly decision: Decision;
  readonly subject?: StateSubject | undefined;
  /** `data-testid` for the denial; its CTA is `<testId>-action`. */
  readonly testId?: string | undefined;
  /** The screen view in its denied state, given the resolved denial. */
  readonly denied: (denial: DenialView) => JSX.Element;
  /** The smart screen, mounted only while the decision allows it. */
  readonly children: JSX.Element;
};

function DeniedScreen(props: Omit<DecisionGateProps, 'children'>) {
  const denial = useDenialView(props);
  return <>{props.denied(denial())}</>;
}

/**
 * Container-side permission gate: mounts `children` (and their queries) only
 * when allowed; otherwise resolves the denial and hands it to the screen's
 * presentational view, so the denied state is a plain-data story.
 *
 * Use it in a screen's container, never in its view: the view takes
 * `denial?: DenialView` and renders `Restriction`. For a refusal that
 * should not replace the screen (a tapped action), use `DenialModal` instead.
 *
 * @example
 * ```tsx
 * <DecisionGate
 *   decision={decision()}
 *   denied={(denial) => <FriendsListScreenView denial={denial} … />}
 * >
 *   <FriendsListContainer />
 * </DecisionGate>
 * ```
 */
export function DecisionGate(props: DecisionGateProps): JSX.Element {
  return (
    <Show
      when={props.decision.allowed}
      fallback={
        <DeniedScreen
          decision={props.decision}
          subject={props.subject}
          testId={props.testId}
          denied={props.denied}
        />
      }
    >
      {props.children}
    </Show>
  );
}
