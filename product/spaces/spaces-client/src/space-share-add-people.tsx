import {
  type CreateAsyncResult,
  createAsync,
} from '@platform/async-client/solid';
import { usePendingOperation } from '@platform/ui-semantic-client/semantic-action';
import { storedText } from '@product/moderation-shared/user-written';
import {
  UserSearchDenied,
  usePeoplePicker,
} from '@product/user-search-client/use-user-search';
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

function addCandidates(
  picker: ReturnType<typeof usePeoplePicker>
): SpaceShareAddPeopleViewProps['candidates'] {
  return {
    get length() {
      return picker.choices()?.length ?? 0;
    },
    at(index: number): SpaceAddCandidate | undefined {
      const profile = picker.choices()?.at(index);
      if (!profile) return undefined;
      const name = storedText(profile.username);
      return {
        id: profile.userId,
        name,
        avatarConfig: profile.avatarConfig,
        bot: false,
        searchText: name,
      };
    },
  };
}

type Addition = CreateAsyncResult<string, [id: string, name: string]>;

function useAdditionOutcome(
  addition: Addition,
  picked: Accessor<SpaceAddCandidate | null>
): Accessor<SpaceAddOutcome | undefined> {
  return createMemo((): SpaceAddOutcome | undefined => {
    const state = addition.state();
    if (state.status === 'success' && state.value !== null) {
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
  const picker = usePeoplePicker(query, listedIds);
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

  const run = (person: SpaceAddCandidate): void => {
    setLastPick(person);
    void addition.run(person.id, person.name).catch(() => undefined);
  };
  const outcome = useAdditionOutcome(addition, lastPick);
  const retry = (): void => {
    const pick = lastPick();
    if (pick !== null) run(pick);
  };

  return {
    get query() {
      return query();
    },
    onQueryChange: setQuery,
    onOpenChange: picker.setOpen,
    candidates: addCandidates(picker),
    get searching() {
      return picker.searching();
    },
    get adding() {
      return addition.loading();
    },
    get access() {
      return picker.canSearch()
        ? { allowed: true as const }
        : { allowed: false as const, notice: <UserSearchDenied /> };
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
  return props.children({
    trigger: (
      <SpaceShareAddPeopleView
        query={state.query}
        onQueryChange={state.onQueryChange}
        onOpenChange={state.onOpenChange}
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
  });
}
