import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Heading } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Loading } from '@platform/ui-semantic-client/semantic-state';
import { GameInformation } from '@product/game-ui-client/game-activity';
import { Summary } from '@product/ui-records-client/summary';

import type { JSX } from '@solidjs/web';

function ResultRowsPlaceholder(): JSX.Element {
  return <Loading scope="section" />;
}

/** A titled block of the match record, on the profile's own surface. */
export function MatchSection(props: {
  readonly title: JSX.Element;
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <Section purpose="collection">
      <Heading purpose="section">{props.title}</Heading>
      {props.children}
    </Section>
  );
}

export function MatchStatsPlaceholder(): JSX.Element {
  const { t } = useLingui();
  return (
    <Summary
      state="pending"
      label={t`Match stats`}
      figures={[
        { label: <Trans>Finished</Trans> },
        { label: <Trans>Wins</Trans> },
        { label: <Trans>Draws</Trans> },
      ]}
    />
  );
}

export function MatchHistoryPlaceholder(): JSX.Element {
  return (
    <Section purpose="results">
      <ResultRowsPlaceholder />
    </Section>
  );
}

/** The stats and the recent activity, held at the size they fill once the results arrive. */
export function MatchActivityPlaceholder(): JSX.Element {
  return (
    <Section purpose="directory">
      <MatchSection title={<Trans>Match stats</Trans>}>
        <MatchStatsPlaceholder />
      </MatchSection>
      <MatchSection title={<Trans>Recent match activity</Trans>}>
        <MatchHistoryPlaceholder />
      </MatchSection>
    </Section>
  );
}

/** The leaderboard rows, held while the standings arrive. */
export function MatchLeaderboardPlaceholder(): JSX.Element {
  return <ResultRowsPlaceholder />;
}

/** The leaderboard card with its title, held while permission or standings arrive. */
export function MatchLeaderboardSectionPlaceholder(): JSX.Element {
  return (
    <GameInformation topic="standings">
      <MatchLeaderboardPlaceholder />
    </GameInformation>
  );
}
