import { Trans } from '@platform/lingui-solid-client/macro';
import { Heading } from '@platform/ui-semantic-client/semantic-content';
import { Section, Task } from '@platform/ui-semantic-client/semantic-section';

import { Loading } from '@platform/ui-semantic-client/semantic-state';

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
