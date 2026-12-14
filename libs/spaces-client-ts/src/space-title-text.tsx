import { Phrase } from '@pkgs/ui-semantic-client-ts/semantic-content';
import type { JSX } from '@solidjs/web';
import { useSpaceDisplayTitle } from './use-space-display-title';

export type SpaceTitleTextProps = {
  spaceId: string;
};

/**
 * Renders the user-set title for a space, falling back to the localized
 * `${hostName}'s space` template when no custom title is set or the
 * moderation policy masks it.
 */
export function SpaceTitleText(props: SpaceTitleTextProps): JSX.Element {
  const title = useSpaceDisplayTitle(() => props.spaceId);
  return <Phrase purpose="citation">{title()}</Phrase>;
}
