import { Phrase } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

/**
 * One observation for the harness, outside the visible interface: hidden
 * from everyone (`hidden`, `aria-hidden`), readable by its test id.
 */
export function SpaceProbe(props: {
  readonly testId: string;
  /** The observation can be told yet; defaults to yes. */
  readonly known?: boolean | undefined;
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <Show when={props.known ?? true}>
      <Section purpose="instrumentation">
        <Phrase purpose="body" testId={props.testId}>
          {props.children}
        </Phrase>
      </Section>
    </Show>
  );
}
