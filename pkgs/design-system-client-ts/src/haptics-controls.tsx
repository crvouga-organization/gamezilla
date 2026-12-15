import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { useHapticsControlState } from '@pkgs/sounds-client-ts/haptics-preference';
import { SmartphoneIcon } from '@pkgs/ui-root-client-ts/icons';
import { MenuRow } from '@pkgs/ui-root-client-ts/menu-row';
import { Switch } from '@pkgs/ui-root-client-ts/switch';
import type { Tracking } from '@pkgs/ui-semantic-client-ts/semantic-page';
import type { JSX } from '@solidjs/web';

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
    <MenuRow
      title={t`Haptic feedback`}
      caption={t`Tactile feedback for controls and gameplay`}
      iconTone="brand"
      leading={<SmartphoneIcon />}
      trailing={
        <Switch
          value={prefs.enabled()}
          onValueChange={prefs.setEnabled}
          aria-label={t`Haptic feedback`}
          dataSet={{ testid: 'haptics-switch', ...props.switchDataSet }}
        />
      }
      dataSet={{ testid: 'settings-haptics', ...props.hapticsDataSet }}
    />
  );
}
