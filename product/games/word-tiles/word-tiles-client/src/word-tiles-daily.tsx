import { t } from '@lingui/core/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { JSX } from '@solidjs/web';
import { type ParentProps, Show } from 'solid-js';

/** The way from any word puzzle to the daily one, kept in the puzzle library. */
export function DailyPractice(
  props: ParentProps<{ disabled: boolean; library: () => void }>
): JSX.Element {
  return (
    <>
      <Show when={!props.disabled}>
        <Section purpose="boardControls">
          <Action
            purpose="alternative"
            label={t`Daily word puzzle`}
            run={props.library}
          />
        </Section>
      </Show>
      {props.children}
    </>
  );
}
