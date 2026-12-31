import { deferredComponent } from '@platform/async-client/deferred-component';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Page } from '@platform/ui-semantic-client/semantic-page';
import { PrimaryJourney } from '@platform/ui-semantic-client/semantic-section';
import type { JSX } from '@solidjs/web';
import { createComponent } from 'solid-js';

export function SettingsLoading(): JSX.Element {
  return (
    <Page
      purpose="settings"
      route="more"
      trail={[
        { name: <Trans>Profile</Trans>, href: '/profile' },
        { name: <Trans>Settings</Trans> },
      ]}
    >
      <></>
    </Page>
  );
}

export const DeferredSettings = deferredComponent(
  () => import('./settings-screen'),
  'SettingsScreen',
  {
    fallback: () => createComponent(SettingsLoading, {}),
    whenMissing: 'reach-the-boundary',
  }
);

export default function MoreRoute(): JSX.Element {
  return (
    <PrimaryJourney purpose="retained-fallback" path="/more">
      <DeferredSettings />
    </PrimaryJourney>
  );
}
