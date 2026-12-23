import { useModeration } from '@libs/moderation-client-ts/moderation-context';
import { usernameText } from '@libs/moderation-shared-ts/display';
import {
  storedText,
  type UserWritten,
} from '@libs/moderation-shared-ts/user-written';
import { useKnownUserProfiles } from '@libs/user-search-client-ts/use-known-user-profiles';
import {
  UserSearchDenied,
  useDebouncedUserSearchEffect,
} from '@libs/user-search-client-ts/use-user-search';
import {
  type CreateAsyncResult,
  createAsync,
} from '@pkgs/async-root-client-ts/solid';
import { usePendingOperation } from '@pkgs/ui-semantic-client-ts/semantic-action';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, createSignal, untrack } from 'solid-js';
import type {
  SpaceAddCandidate,
  SpaceAddOutcome,
  SpaceShareAddPeopleViewProps,
} from './space-share-add-people-view';
import {
  SpaceShareAddPeopleFeedback,
  SpaceShareAddPeopleView,
} from './space-share-add-people-view';
import { useAddSpaceUser } from './use-add-space-user';

type FoundProfile = {
  readonly userId: string;
  readonly username: UserWritten<'username'>;
  readonly avatarConfig?: string | null | undefined;
};

function useAddCandidates(
  listedIds: () => ReadonlySet<string>,
  known: ReturnType<typeof useKnownUserProfiles>,
  search: ReturnType<typeof useDebouncedUserSearchEffect>
): Accessor<readonly SpaceAddCandidate[]> {
  const moderation = useModeration();
  return createMemo((): readonly SpaceAddCandidate[] =>
    [
      ...new Map(
        [...known.profiles(), ...search.results].map(
          (profile: FoundProfile) => [profile.userId, profile]
        )
      ).values(),
    ]
      .filter((profile) => !listedIds().has(profile.userId))
      .map((profile) => ({
        id: profile.userId,
        name: usernameText(moderation(), profile.username, profile.userId),
        avatarConfig: profile.avatarConfig ?? null,
        bot: false,
        searchText: storedText(profile.username),
      }))
  );
}

type Addition = CreateAsyncResult<string, [id: string, name: string]>;

function useAdditionOutcome(
  addition: Addition,
  picked: Accessor<SpaceAddCandidate | null>
): Accessor<SpaceAddOutcome | undefined> {
  return createMemo((): SpaceAddOutcome | undefined => {
    const state = addition.state();
    if (state.status === 'success') {
      return { kind: 'added', name: state.value };
    }
    if (state.status !== 'error') return undefined;
    return {
      kind: 'failed',
      name: untrack(picked)?.name ?? '',
      reason: state.error.message,
    };
  });
}

function useSpaceAddPeople(
  spaceId: Accessor<string>,
  listedIds: Accessor<ReadonlySet<string>>
): SpaceShareAddPeopleViewProps {
  const add = useAddSpaceUser();
  const [query, setQuery] = createSignal('');
  const search = useDebouncedUserSearchEffect(query);
  const known = useKnownUserProfiles(query);
  const [lastPick, setLastPick] = createSignal<SpaceAddCandidate | null>(null);
  const addition = createAsync({
    operation: async (_context, id: string, name: string) => {
      await add(spaceId(), id);
      setQuery('');
      return name;
    },
  });
  usePendingOperation(addition.loading, () =>
    addition.cancelAll('Leaving while adding a person')
  );

  const candidates = useAddCandidates(listedIds, known, search);

  const run = (person: SpaceAddCandidate): void => {
    setLastPick(person);
    void addition.run(person.id, person.name).catch(() => undefined);
  };
  const outcome = useAdditionOutcome(addition, lastPick);
  const retry = (): void => {
    const pick = lastPick();
    if (pick !== null) run(pick);
  };

  const access = createMemo<SpaceShareAddPeopleViewProps['access']>(() =>
    search.canSearch
      ? { allowed: true }
      : { allowed: false, notice: <UserSearchDenied /> }
  );

  return {
    get query() {
      return query();
    },
    onQueryChange: setQuery,
    get candidates() {
      return candidates();
    },
    get searching() {
      return search.searching || known.isLoading();
    },
    get adding() {
      return addition.loading();
    },
    get access() {
      return access();
    },
    onPick: run,
    get outcome() {
      return outcome();
    },
    onRetry: retry,
  };
}

export function SpaceShareAddPeople(props: {
  readonly spaceId: string;
  readonly listedIds: ReadonlySet<string>;
  readonly children: (parts: {
    readonly trigger: JSX.Element;
    readonly feedback: JSX.Element;
  }) => JSX.Element;
}): JSX.Element {
  const state = useSpaceAddPeople(
    () => props.spaceId,
    () => props.listedIds
  );
  return (
    <>
      {props.children({
        trigger: (
          <SpaceShareAddPeopleView
            query={state.query}
            onQueryChange={state.onQueryChange}
            candidates={state.candidates}
            searching={state.searching}
            adding={state.adding}
            access={state.access}
            onPick={state.onPick}
            outcome={state.outcome}
            onRetry={state.onRetry}
          />
        ),
        feedback: (
          <SpaceShareAddPeopleFeedback
            access={state.access}
            outcome={state.outcome}
            onRetry={state.onRetry}
          />
        ),
      })}
    </>
  );
}
