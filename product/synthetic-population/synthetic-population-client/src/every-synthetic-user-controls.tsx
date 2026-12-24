import type { SyntheticPopulationBulkCommand } from '@product/synthetic-population-shared/config';
import { useLingui } from '@platform/lingui-solid-client/macro';
import type { DenialView } from '@platform/ui-semantic-client/semantic-state';
import { Change, Refusal } from '@platform/ui-semantic-client/semantic-surface';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

export type EveryCommand = SyntheticPopulationBulkCommand['command'];

/**
 * The surfaces behind "Pause every" / "Resume every": for a person who may
 * control, a confirmation that hands over to a dialog of its own for the
 * wait and the outcome; for anyone else, the reason they may not. `asking` is
 * the command just pressed.
 */
export function EverySyntheticUserDialogs(props: {
  asking: EveryCommand | null;
  onClose: () => void;
  canControl: boolean;
  /** Why a person who may not control is refused. */
  denial: DenialView | undefined;
  command: (value: EveryCommand) => Promise<void>;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Show
      when={props.canControl}
      fallback={
        <Show when={props.denial}>
          {(denial) => (
            <Refusal
              denial={denial()}
              visible={props.asking !== null}
              onDismiss={() => props.onClose()}
            />
          )}
        </Show>
      }
    >
      <Change
        consequence="change"
        visible={props.asking === 'pause-all'}
        onClose={() => props.onClose()}
        title={t`Pause every Synthetic User?`}
        message={t`Each one finishes its ongoing game, then starts nothing new until resumed.`}
        operation={() => props.command('pause-all')}
        submitLabel={t`Pause all`}
        successTitle={t`Every Synthetic User is paused`}
        errorTitle={t`Couldn't pause every Synthetic User`}
        errorBody={t`Refresh to see which ones changed, then try again.`}
        submitDataSet={{ testid: 'synthetic-population-pause-all-confirm' }}
        successDataSet={{ testid: 'synthetic-population-every-done' }}
        dismissDataSet={{ testid: 'synthetic-population-every-dismiss' }}
      />
      <Change
        consequence="change"
        visible={props.asking === 'resume-all'}
        onClose={() => props.onClose()}
        title={t`Resume every Synthetic User?`}
        message={t`Each one starts its activities again.`}
        operation={() => props.command('resume-all')}
        submitLabel={t`Resume all`}
        successTitle={t`Every Synthetic User is resumed`}
        errorTitle={t`Couldn't resume every Synthetic User`}
        errorBody={t`Refresh to see which ones changed, then try again.`}
        submitDataSet={{ testid: 'synthetic-population-resume-all-confirm' }}
        successDataSet={{ testid: 'synthetic-population-every-done' }}
        dismissDataSet={{ testid: 'synthetic-population-every-dismiss' }}
      />
    </Show>
  );
}
