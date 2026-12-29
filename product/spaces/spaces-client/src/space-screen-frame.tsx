import { DeferredFallback } from '@platform/async-client/deferred-component';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { Loading } from '@platform/ui-semantic-client/semantic-state';
import { AfterOpening, SpaceVisit } from '@product/space-ui-client/visit';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { createMemo, Show, Loading as Suspense } from 'solid-js';
import { SpaceScreenNotice, useSpaceScreenChrome } from './space-screen-chrome';

type Change = { joined: readonly string[]; left: readonly string[] };

type Roster = {
  room: string;
  names: Map<string, string>;
  update?: Change | undefined;
};

function usePeopleChange(chrome: ReturnType<typeof useSpaceScreenChrome>) {
  const { t } = useLingui();
  function nameOf(names: Map<string, string>, id: string | undefined) {
    return (id && names.get(id)) || t`Someone`;
  }
  function describe(previous: Roster, names: Map<string, string>) {
    const joined = [...names.keys()].filter((id) => !previous.names.has(id));
    const left = [...previous.names.keys()].filter((id) => !names.has(id));
    if (!joined.length && !left.length) return previous.update;
    return { joined, left: left.map((id) => nameOf(previous.names, id)) };
  }
  function words({ joined, left }: Change, names: Map<string, string>) {
    const arrival = nameOf(names, joined[0]);
    const departure = left[0] ?? '';
    const changes = [];
    if (joined.length)
      changes.push(
        joined.length === 1
          ? t`${arrival} joined`
          : t`${joined.length} people joined`
      );
    if (left.length)
      changes.push(
        left.length === 1 ? t`${departure} left` : t`${left.length} people left`
      );
    return { change: joined, text: changes.join(' · ') };
  }
  const roster = createMemo<Roster | undefined>((previous) => {
    if (
      chrome.status !== 'ready' ||
      !chrome.presentPeople?.some((person) => person.you)
    )
      return undefined;
    const room = chrome.spaceId;
    const names = new Map(
      chrome.presentPeople
        .filter((person) => !person.you)
        .map(({ id, name }) => [id, name])
    );
    if (!previous || previous.room !== room) return { room, names };
    return { room, names, update: describe(previous, names) };
  });
  return createMemo(
    () => {
      const current = roster();
      return current?.update && words(current.update, current.names);
    },
    { equals: (a, b) => a?.change === b?.change && a?.text === b?.text }
  );
}

export function SpaceScreenFrame(props: {
  readonly children: JSX.Element;
  /** Not yet known whether the viewer is in the space. */
  readonly arriving?: boolean | undefined;
}): JSX.Element {
  const chrome = useSpaceScreenChrome();
  const change = usePeopleChange(chrome);
  const spinner = createMemo(
    () => <Loading scope="page" dataSet={{ testid: Handles.spaceLoading }} />,
    { lazy: true }
  );
  return (
    <SpaceVisit
      arriving={props.arriving}
      peopleChange={change()}
      visit={chrome}
      notice={<SpaceScreenNotice />}
    >
      <AfterOpening>
        <DeferredFallback value={null}>
          <Suspense fallback={spinner()}>
            <Show when={chrome.status === 'ready'} fallback={spinner()}>
              {props.children}
            </Show>
          </Suspense>
        </DeferredFallback>
      </AfterOpening>
    </SpaceVisit>
  );
}
