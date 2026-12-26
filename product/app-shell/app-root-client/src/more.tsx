import { deferredComponent } from '@platform/async-client/deferred-component';
import { PrimaryJourney } from '@platform/ui-semantic-client/semantic-section';
import type { JSX } from '@solidjs/web';

export const DeferredSettings = deferredComponent(
  () => import('./settings-screen'),
  'SettingsScreen'
);

export default function MoreRoute(): JSX.Element {
  return (
    <PrimaryJourney purpose="retained-fallback" path="/more">
      <DeferredSettings />
    </PrimaryJourney>
  );
}
