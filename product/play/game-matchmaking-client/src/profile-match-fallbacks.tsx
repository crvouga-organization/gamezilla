import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Heading } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section, Task } from '@pkgs/ui-semantic-client-ts/semantic-section';

import { Loading } from '@pkgs/ui-semantic-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';

/** What the Profile draws for its match sections while their code downloads, kept small because it ships with the opening code. */
export function MatchActivityFallback(): JSX.Element {
  return (
    <Section purpose="orderedTasks">
      <Task>
        <Heading purpose="section">
          <Trans>Match stats</Trans>
        </Heading>
        <Loading scope="section" />
      </Task>
      <Task>
        <Heading purpose="section">
          <Trans>Recent match activity</Trans>
        </Heading>
        <Loading scope="section" />
      </Task>
    </Section>
  );
}

export function MatchLeaderboardFallback(): JSX.Element {
  return (
    <Task dataSet={{ testid: 'profile-match-leaderboard' }}>
      <Heading purpose="section">
        <Trans>Match leaderboard</Trans>
      </Heading>
      <Loading scope="section" />
    </Task>
  );
}
