import { Phrase } from '@platform/ui-semantic-client/semantic-content';

import type { JSX } from '@solidjs/web';

export type AccountDeviceUserAgentBlockProps = {
  readonly userAgent: string;
};

/** The browser's own description of itself, selectable for a support request. */
export function AccountDeviceUserAgentBlock(
  props: AccountDeviceUserAgentBlockProps
): JSX.Element {
  return <Phrase purpose="agent">{props.userAgent}</Phrase>;
}
