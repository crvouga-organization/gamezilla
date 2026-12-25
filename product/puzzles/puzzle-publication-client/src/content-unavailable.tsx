import { useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import {
  type DenialView,
  Failure,
  Restriction,
} from '@platform/ui-semantic-client/semantic-state';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

type WayBack = { readonly onReturnToLibrary: () => void };

/**
 * A puzzle, pack, attempt or draft that cannot be shown here: removed for
 * good, or not on this device yet. Either way the puzzles are the way on.
 */
export function ContentUnavailable(
  props: WayBack & {
    readonly cause: 'gone' | 'missing';
    readonly title: string;
    readonly scope?: 'page' | 'section' | undefined;
    readonly testId?: string | undefined;
  }
): JSX.Element {
  const { t } = useLingui();
  return (
    <Failure
      scope={props.scope ?? 'page'}
      title={props.title}
      body={
        props.cause === 'gone'
          ? t`It was removed, or it belongs to another account. Return to puzzles to open another.`
          : t`Return to puzzles, reconnect and open it again. Your saved work is kept.`
      }
      next={{
        label: t`Return to puzzles`,
        onClick: () => props.onReturnToLibrary(),
      }}
      dataSet={props.testId === undefined ? {} : { testid: props.testId }}
    />
  );
}

/** Why the person may not open this, always with a way back to the puzzles. */
export function ContentDenied(
  props: WayBack & { readonly denial: DenialView }
): JSX.Element {
  const { t } = useLingui();
  return (
    <Show
      when={props.denial.action === undefined}
      fallback={
        <Section purpose="denial">
          <Restriction denial={props.denial} />
          <Action
            purpose="alternative"
            label={t`Return to puzzles`}
            run={() => props.onReturnToLibrary()}
            dataSet={{ testid: 'content-return' }}
          />
        </Section>
      }
    >
      <Restriction
        denial={{
          ...props.denial,
          action: {
            label: t`Return to puzzles`,
            onPress: () => props.onReturnToLibrary(),
          },
        }}
      />
    </Show>
  );
}
