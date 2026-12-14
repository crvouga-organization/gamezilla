import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { SessionStatus } from '@pkgs/ui-semantic-client-ts/semantic-status';

import type { JSX } from '@solidjs/web';

/**
 * "Live" tag on a miniplayer row (its entries are always live), centered on
 * the row: the badge itself sits at the start of its box.
 */
export function MiniplayerLiveBadge(): JSX.Element {
  return (
    <Section purpose="unit">
      <SessionStatus state="live" />
    </Section>
  );
}
