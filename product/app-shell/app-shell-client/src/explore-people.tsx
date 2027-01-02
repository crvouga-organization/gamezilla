import { Trans } from '@platform/lingui-solid-client/macro';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Empty } from '@platform/ui-semantic-client/semantic-state';
import { FriendsSection } from '@product/friends-client/friends-section';
import {
  RecommendedPeople,
  useRecommendedPeople,
} from '@product/friends-client/recommended-friends-section';
import { useFriends } from '@product/friends-client/use-friends';
import {
  RecommendedSpacesView,
  useRecommendedSpaces,
} from '@product/spaces-client/recommended-spaces-section';
import { openSpaceDetail } from '@product/spaces-client/space-routes';
import { preloadSpaceEntry } from '@product/spaces-client/space-screen-module';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';

/**
 * The people in reach and where they are: spaces to join first because they
 * end, then friends, then likely friends. Everything waits for the first
 * answers, so no section arrives above one already being read.
 */
export function ExplorePeople(): JSX.Element {
  const router = useRouter();
  const spaces = useRecommendedSpaces();
  const suggested = useRecommendedPeople();
  const { friends, isLoading } = useFriends();
  const ready = createMemo<boolean>(
    (was) =>
      was === true || (spaces.settled() && suggested.settled() && !isLoading())
  );
  const anyone = () =>
    spaces.spaces().length + friends().length + suggested.people().length > 0;
  const failure = () => {
    const unread = spaces.unread();
    return unread
      ? {
          title: <Trans>Couldn’t load people and spaces</Trans>,
          offline: unread === 'offline',
          retry: spaces.retry,
        }
      : undefined;
  };
  return (
    <Show
      when={ready() && anyone()}
      fallback={
        <Empty
          scope="page"
          announce
          read={{ pending: !ready(), failure: failure() }}
          subject="friends"
          title={<Trans>Find your friends</Trans>}
          body={
            <Trans>
              Search for a username above. People you share a space with will
              show up here.
            </Trans>
          }
          dataSet={{ testid: 'explore-empty' }}
        />
      }
    >
      <Section purpose="directory" testId="explore-people">
        <RecommendedSpacesView
          spaces={spaces.spaces()}
          problem={spaces.problem()}
          onHost={(id) => router.push(`/profile/user/${id}`)}
          onJoinSpace={(spaceId) => {
            void preloadSpaceEntry();
            openSpaceDetail(router, spaceId);
          }}
        />
        <FriendsSection friends={friends()} />
        <RecommendedPeople people={suggested.people()} />
      </Section>
    </Show>
  );
}
