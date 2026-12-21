import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { SmartphoneIcon } from '@pkgs/ui-root-client-ts/icons';
import {
  MenuRow,
  type MenuRowIconTone,
} from '@pkgs/ui-root-client-ts/menu-row';
import { Switch } from '@pkgs/ui-root-client-ts/switch';
import type { Tracking } from '@pkgs/ui-semantic-client-ts/semantic-page';
import type { JSX } from '@solidjs/web';
import { createUniqueId, Show } from 'solid-js';
import { useHapticsControlState } from './haptics-preference';

/** The visible words activate one native switch, with one keyboard stop. */
export function PreferenceSwitchRow(props: {
  title: string;
  caption?: string;
  leading: JSX.Element;
  iconTone: MenuRowIconTone;
  value: boolean;
  onChange: (next: boolean) => void;
  rowDataSet: Tracking;
  switchDataSet: Tracking;
}): JSX.Element {
  const id = `preference-${createUniqueId()}`;
  const description = `${id}-description`;
  return (
    <MenuRow
      title={
        <label class="cursor-pointer" for={id}>
          {props.title}
        </label>
      }
      caption={
        <Show when={props.caption}>
          {(caption) => (
            <label class="cursor-pointer" for={id} id={description}>
              {caption()}
            </label>
          )}
        </Show>
      }
      leading={props.leading}
      iconTone={props.iconTone}
      trailing={
        <Switch
          id={id}
          aria-label={props.title}
          aria-describedby={props.caption ? description : undefined}
          value={props.value}
          onValueChange={props.onChange}
          dataSet={props.switchDataSet}
        />
      }
      dataSet={props.rowDataSet}
    />
  );
}

export type HapticsPreferenceRowProps = {
  /** Optional `data-*` attributes on the haptic feedback toggle row. */
  readonly hapticsDataSet?: Tracking | undefined;
  /** Optional `data-*` attributes on the haptic feedback Switch control. */
  readonly switchDataSet?: Tracking | undefined;
};

/**
 * Encapsulated settings row for toggling tactile haptic feedback directly against
 * `DesignSystemProvider` / `HapticsPreferenceProvider`.
 */
export function HapticsPreferenceRow(
  props: HapticsPreferenceRowProps
): JSX.Element {
  const { t } = useLingui();
  const prefs = useHapticsControlState();
  return (
    <PreferenceSwitchRow
      title={t`Haptic feedback`}
      caption={t`Tactile feedback for controls and gameplay`}
      iconTone="brand"
      leading={<SmartphoneIcon />}
      value={prefs.enabled()}
      onChange={prefs.setEnabled}
      switchDataSet={{ testid: 'haptics-switch', ...props.switchDataSet }}
      rowDataSet={{ testid: 'settings-haptics', ...props.hapticsDataSet }}
    />
  );
}
