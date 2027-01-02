import { Trans } from '@platform/lingui-solid-client/macro';
import { Heading } from '@platform/ui-semantic-client/semantic-content';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { useQuickPlayGames } from '@product/quick-play-client/quick-play-games';
import ExploreGames from '@product/spaces-client/lobby-games';
import { RecommendedSpacesSection } from '@product/spaces-client/recommended-spaces-section';
import { openSpaceDetail } from '@product/spaces-client/space-routes';
import { preloadSpaceEntry } from '@product/spaces-client/space-screen-module';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

/**
 * Games are on the device and come first. Spaces wait for the server, so they
 * come last, where their arrival moves nothing a person is about to press.
 */
export default function ExploreHub(): JSX.Element {
  const router = useRouter();
  const games = useQuickPlayGames();
  const openSpace = (spaceId: string): void => {
    void preloadSpaceEntry();
    openSpaceDetail(router, spaceId);
  };
  return (
    <Section purpose="directory">
      <Show when={games().length > 0}>
        <ExploreGames games={games()} />
      </Show>
      <Section purpose="collection">
        <Heading purpose="section">
          <Trans>Spaces</Trans>
        </Heading>
        <RecommendedSpacesSection onJoinSpace={openSpace} />
      </Section>
    </Section>
  );
}
