import { GameSection } from '@pkgs/game-ui-client-ts/game-section';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { MetricStrip } from '@pkgs/ui-root-client-ts/metric-strip';
import { Heading } from '@pkgs/ui-root-client-ts/semantic-content';
import { Loading } from '@pkgs/ui-root-client-ts/semantic-state';

import { StackVertical } from '@pkgs/ui-root-client-ts/stack';
import { Surface } from '@pkgs/ui-root-client-ts/surface';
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
    <StackVertical gap="sm">
      <Heading purpose="section">{props.title}</Heading>
      {props.children}
    </StackVertical>
  );
}

/** The stats and the recent activity, held at the size they fill once the results arrive. */
export function MatchActivityPlaceholder(): JSX.Element {
  const { t } = useLingui();
  return (
    <StackVertical gap="xl">
      <MatchSection title={<Trans>Match stats</Trans>}>
        <MetricStrip
          aria-label={t`Match stats`}
          metrics={[
            {
              label: <Trans>Finished</Trans>,
              value: <Loading scope="operation" />,
            },
            {
              label: <Trans>Wins</Trans>,
              value: <Loading scope="operation" />,
            },
            {
              label: <Trans>Draws</Trans>,
              value: <Loading scope="operation" />,
            },
          ]}
        />
      </MatchSection>
      <MatchSection title={<Trans>Recent match activity</Trans>}>
        <Surface kind="panel">
          <ResultRowsPlaceholder />
        </Surface>
      </MatchSection>
    </StackVertical>
  );
}

/** The leaderboard rows, held while the standings arrive. */
export function MatchLeaderboardPlaceholder(): JSX.Element {
  return <ResultRowsPlaceholder />;
}

/** The leaderboard card with its title, held while permission or standings arrive. */
export function MatchLeaderboardSectionPlaceholder(): JSX.Element {
  return (
    <GameSection
      title={<Trans>Match leaderboard</Trans>}
      dataSet={{ testid: 'profile-match-leaderboard' }}
    >
      <MatchLeaderboardPlaceholder />
    </GameSection>
  );
}
