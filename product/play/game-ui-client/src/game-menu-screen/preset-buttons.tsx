import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { SdkButton } from '@platform/ui-client/button-parts';
import { useConfirmNavigation } from '@platform/ui-client/pending-navigation';
import { useUiCue } from '@platform/ui-client/theme-context';
import { For, Show } from 'solid-js';
import styles from './game-menu-screen.module.css';

export type SetupPresetOption = {
  readonly key: string;
  readonly label: string;
  readonly action: string;
  readonly last: boolean;
  readonly start: () => void;
};

/** One button per bot setup preset that starts it after navigation is confirmed; the last played preset is marked and all are disabled while `opening`. */
export function PresetButtons(props: {
  presets: readonly SetupPresetOption[];
  opening: boolean;
}) {
  const confirmNavigation = useConfirmNavigation();
  const cue = useUiCue();
  const { t } = useLingui();
  return (
    <div
      class={styles['presets']}
      role="group"
      aria-label={t`Start a game against bots`}
    >
      <For keyed={false} each={props.presets}>
        {(item) => (
          <SdkButton
            type="button"
            class={`${styles['preset']} clickable clickableTint`}
            data-testid={`bot-preset-${item().key}`}
            data-last={String(item().last)}
            aria-label={
              item().last
                ? t`${item().label} Last played · ${item().action}`
                : t`${item().label} · ${item().action}`
            }
            disabled={props.opening}
            onClick={() => {
              cue('forward');
              confirmNavigation(item().start);
            }}
          >
            <span class="text textLabel">{item().label}</span>
            <Show when={item().last}>
              <span class="text textCaption">
                <Trans>Last played</Trans>
              </span>
            </Show>
          </SdkButton>
        )}
      </For>
    </div>
  );
}
