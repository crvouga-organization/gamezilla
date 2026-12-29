import { Trans } from '@platform/lingui-solid-client/macro';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import type { JSX } from '@solidjs/web';
import { Match, Switch } from 'solid-js';
import type { MembershipBenefit } from './membership-benefits';

export function MembershipBenefitText(props: {
  readonly benefit: MembershipBenefit;
}): JSX.Element {
  return (
    <Switch>
      <Match when={props.benefit === PERMISSION.profileShowMembershipBadge}>
        <Trans>An optional profile badge, hidden until you turn it on</Trans>
      </Match>
      <Match when={props.benefit === PERMISSION.profileApplyTheme}>
        <Trans>Exclusive themes for your profile</Trans>
      </Match>
      <Match when={props.benefit === PERMISSION.spacesApplyTheme}>
        <Trans>Exclusive themes everyone can see in spaces you host</Trans>
      </Match>
    </Switch>
  );
}
