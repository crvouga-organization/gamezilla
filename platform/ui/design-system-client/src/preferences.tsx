import { useLingui } from '@platform/lingui-solid-client/macro';
import { ThemePreferenceRow } from '@platform/ui-client/theme-controls';
import { Collection } from '@platform/ui-semantic-client/semantic-collection';
import type { JSX } from '@solidjs/web';
import { Match, Switch } from 'solid-js';
import { HapticsPreferenceRow } from './preference-switches';
import { SoundPreferenceRows } from './sound-controls';

type Access =
  | { scope: 'space' | 'device'; children?: never }
  | { scope: 'sound'; children?: JSX.Element };
/** Let the visitor change the preferences supported by this environment. */
export function Preferences(props: Access) {
  const { t } = useLingui();
  return (
    <Switch
      fallback={
        <Collection scope="sequence">
          <SoundPreferenceRows />
          <HapticsPreferenceRow />
        </Collection>
      }
    >
      <Match when={props.scope === 'device'}>
        <Collection
          scope="topic"
          title={t`Preferences`}
          summary={t`On this device`}
        >
          <ThemePreferenceRow />
          <HapticsPreferenceRow />
        </Collection>
      </Match>
      <Match when={props.scope === 'sound'}>
        <Collection
          scope="topic"
          title={t`Sound`}
          summary={t`Volume and what plays`}
        >
          <SoundPreferenceRows channels="disclosed" />
          {props.children}
        </Collection>
      </Match>
    </Switch>
  );
}
