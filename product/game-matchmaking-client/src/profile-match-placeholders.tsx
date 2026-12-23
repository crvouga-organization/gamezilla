import { GameInformation } from '@platform/game-ui-client/game-activity';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Summary } from '@platform/ui-records-client/summary';
import { Heading } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Loading } from '@platform/ui-semantic-client/semantic-state';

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

/** The stats and the recent activity, held at the size they fill once the results arrive. */
export function MatchActivityPlaceholder(): JSX.Element {
  const { t } = useLingui();
  return (
    <Section purpose="directory">
      <MatchSection title={<Trans>Match stats</Trans>}>
        <Summary
          state="pending"
          label={t`Match stats`}
          figures={[
            {
              label: <Trans>Finished</Trans>,
            },
            {
              label: <Trans>Wins</Trans>,
            },
            {
              label: <Trans>Draws</Trans>,
            },
          ]}
        />
      </MatchSection>
      <MatchSection title={<Trans>Recent match activity</Trans>}>
        <Section purpose="results">
          <ResultRowsPlaceholder />
        </Section>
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
