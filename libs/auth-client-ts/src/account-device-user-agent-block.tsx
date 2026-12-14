import { Phrase } from '@pkgs/ui-semantic-client-ts/semantic-content';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

export type AccountDeviceUserAgentBlockProps = {
  readonly userAgent: string | null;
};

/** Web user-agent string when present, as a section footer run. */
export function AccountDeviceUserAgentBlock(
  props: AccountDeviceUserAgentBlockProps
): JSX.Element {
  return (
    <Show when={props.userAgent}>
      {(ua) => <Phrase purpose="agent">{ua()}</Phrase>}
    </Show>
  );
}
