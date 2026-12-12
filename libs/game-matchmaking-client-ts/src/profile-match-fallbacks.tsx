import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Card } from '@pkgs/ui-root-client-ts/card';
import { Heading } from '@pkgs/ui-root-client-ts/semantic-content';

import { Loading } from '@pkgs/ui-root-client-ts/semantic-state';

import { StackVertical } from '@pkgs/ui-root-client-ts/stack';
import type { JSX } from '@solidjs/web';

/** What the Profile draws for its match sections while their code downloads, kept small because it ships with the opening code. */
export function MatchActivityFallback(): JSX.Element {
  return (
    <StackVertical gap="lg" dataSet={{ 'waits-in-order': '' }}>
      <Card>
        <Heading purpose="section">
          <Trans>Match stats</Trans>
        </Heading>
        <Loading scope="section" />
      </Card>
      <Card>
        <Heading purpose="section">
          <Trans>Recent match activity</Trans>
        </Heading>
        <Loading scope="section" />
      </Card>
    </StackVertical>
  );
}

export function MatchLeaderboardFallback(): JSX.Element {
  return (
    <Card dataSet={{ testid: 'profile-match-leaderboard' }}>
      <Heading purpose="section">
        <Trans>Match leaderboard</Trans>
      </Heading>
      <Loading scope="section" />
    </Card>
  );
}
