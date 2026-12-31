import { t } from '@lingui/core/macro';
import { openRemoteActor } from '@platform/actor-shared/actor';
import {
  useFrameWork,
  useScreenActive,
} from '@platform/clock-client/display-refresh';
import {
  createSteadyEffect,
  createSteadyMemo,
} from '@platform/clock-client/steady';
import { createMemo, createSignal, onCleanup } from 'solid-js';
import { type ArchiveRequest, archiveMirror } from './archive-mirror';
import { archiveContract } from './archive-search';
import type { GameHistoryScreenViewProps } from './game-history-screen-view';
import type { GameType, parseHistorySearch } from './history-filter';

type Mirror = ReturnType<typeof archiveMirror>;
type Result = Awaited<ReturnType<Mirror['search']>>;

function useMirror(needed: () => boolean) {
  const work = useFrameWork();
  const [failed, fail] = createSignal(false);
  const mirror = createMemo(() => {
    if (!needed() || failed()) return;
    const actor = openRemoteActor(archiveContract);
    if (!actor) return;
    const session = archiveMirror(actor, work);
    onCleanup(session.stop);
    return session;
  });
  return { mirror, fallback: () => fail(true) };
}

function useProfiles(
  props: GameHistoryScreenViewProps,
  mirror: () => Mirror | undefined
) {
  return createMemo(() => {
    if (!mirror()) return [];
    const groups = props.namePages;
    if (groups) return groups;
    const names = props.names;
    return names ? [names] : [];
  });
}
export function useArchiveSearch(
  props: GameHistoryScreenViewProps,
  criteria: () => ReturnType<typeof parseHistorySearch>,
  gameType: () => GameType
) {
  const active = useScreenActive();
  const needed = createMemo(
    () => active() && !!criteria().text && props.records.length >= 512
  );
  const { mirror, fallback } = useMirror(needed);
  const profiles = useProfiles(props, mirror);
  const input = createSteadyMemo((): ArchiveRequest | undefined => {
    if (!mirror()) return;
    const { term, playerOnly } = criteria();
    return {
      rows: props.records,
      names: profiles(),
      moves: !playerOnly,
      lookup: {
        kind: 'find',
        term,
        type: gameType(),
        bot: t`Bot`.normalize('NFC').toLowerCase(),
        local: t`Player on this device`.normalize('NFC').toLowerCase(),
      },
    };
  });
  const [answer, setAnswer] = createSignal<{
    request: ArchiveRequest;
    result: Result;
  }>();
  createSteadyEffect(
    () => ({ session: mirror(), request: input() }),
    ({ session, request }) => {
      setAnswer(undefined);
      if (!request || !session) return;
      const controller = new AbortController();
      const { signal } = controller;
      void session.search(request, signal).then(
        (result) => {
          if (!signal.aborted) setAnswer({ request, result });
        },
        () => {
          if (!signal.aborted) fallback();
        }
      );
      return () => controller.abort();
    }
  );
  const result = createMemo(() => {
    const response = answer();
    return response && response.request === input()
      ? response.result
      : undefined;
  });
  return { enabled: () => !!mirror(), result };
}
