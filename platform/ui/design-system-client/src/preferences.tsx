import { useLingui } from '@platform/lingui-solid-client/macro';
import { ThemePreferenceRow } from '@platform/ui-client/theme-controls';
import { Collection } from '@platform/ui-semantic-client/semantic-collection';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { HapticsPreferenceRow } from './preference-switches';
import { SoundPreferenceRows } from './sound-controls';

type Access =
  | { scope: 'space'; children?: never }
  | { scope: 'device'; children?: JSX.Element };
/** Let the visitor change the preferences supported by this environment. */
export function Preferences(props: Access) {
  const { t } = useLingui();
  return (
    <Show
      when={props.scope === 'device'}
      fallback={
        <Collection scope="sequence">
          <SoundPreferenceRows />
          <HapticsPreferenceRow />
        </Collection>
      }
    >
      <Collection
        scope="topic"
        title={t`Preferences`}
        summary={t`On this device`}
      >
        <ThemePreferenceRow />
        <HapticsPreferenceRow />
      </Collection>
      <Collection
        scope="topic"
        title={t`Sound`}
        summary={t`Volume and what plays`}
      >
        <SoundPreferenceRows channels="disclosed" />
        {props.children}
      </Collection>
    </Show>
  );
}
