import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Heading,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { Section, Task } from '@platform/ui-semantic-client/semantic-section';

import { Loading } from '@platform/ui-semantic-client/semantic-state';
import { Summary } from '@product/ui-records-client/summary';

import type { JSX } from '@solidjs/web';

const HELD_LINE = '\u00a0';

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

/** What the viewer and this person played, titled before its code has downloaded. */
export function HeadToHeadSection(props: {
  readonly name: string;
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <Section purpose="collection" testId="profile-head-to-head">
      <Heading purpose="section">
        <Trans>You and {props.name}</Trans>
      </Heading>
      {props.children}
    </Section>
  );
}

/** The shared record on its way: its figures and its one line hold their place, so the page stays still when it lands. */
export function HeadToHeadPending(): JSX.Element {
  const { t } = useLingui();
  return (
    <>
      <Summary
        state="pending"
        label={t`Your record together`}
        figures={[
          { label: <Trans>You won</Trans> },
          { label: <Trans>They won</Trans> },
          { label: <Trans>Draws</Trans> },
        ]}
      />
      <Narrative purpose="byline" meaning="inactive">
        {HELD_LINE}
      </Narrative>
    </>
  );
}
