import { PrimaryJourney } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import { SettingsScreen } from './settings-screen';

export default function MoreRoute(): JSX.Element {
  return (
    <PrimaryJourney purpose="retained-fallback" path="/more">
      <SettingsScreen />
    </PrimaryJourney>
  );
}
