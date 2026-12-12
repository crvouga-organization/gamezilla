import type { UiTreatment } from '@pkgs/permissions-shared-ts/policy';
import { KeyRoundIcon } from '@pkgs/ui-root-client-ts/icons';
import { Action } from '@pkgs/ui-root-client-ts/semantic-action';
import type { JSX } from '@solidjs/web';
import { Match, Switch } from 'solid-js';

export type GatedAccess = 'allowed' | UiTreatment;

export type GatedViewProps = {
  readonly access: GatedAccess;
  /** The policy action, as the lock button's `data-action` handle. */
  readonly action: string;
  /** A tap on the lock button; the container opens the denial surface. */
  readonly onLocked: () => void;
  readonly children: JSX.Element;
};

/**
 * Presentational half of `Gated`: `allowed` and `soft` render `children`,
 * `hide` renders nothing, `lock` renders `children` as a key-marked button
 * whose tap asks for the denial. `Gated` decides the access; the denial copy
 * itself comes from `DenialSurface` / `DenialModal`.
 */
export function GatedView(props: GatedViewProps): JSX.Element {
  return (
    <Switch fallback={props.children}>
      <Match when={props.access === 'allowed'}>{props.children}</Match>
      <Match when={props.access === 'hide'}>{null}</Match>
      <Match when={props.access === 'lock'}>
        <Action
          purpose="alternative"
          icon={KeyRoundIcon}
          label={props.children}
          run={() => props.onLocked()}
          dataSet={{ testid: 'permission-locked', action: props.action }}
        />
      </Match>
    </Switch>
  );
}
