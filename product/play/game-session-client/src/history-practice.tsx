import { useClockContext } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { dateTimeFormat } from '@platform/intl-format-client/intl-format';
import { useKvOptional } from '@platform/kv-client/solid';
import type { Kv } from '@platform/kv-shared/interface';
import { Plural, Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Loading } from '@platform/ui-semantic-client/semantic-state';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';
import { useMyId } from '@product/auth-client/use-current-user';
import {
  useGamePresentation,
  useTurnGames,
} from '@product/turn-game-client/turn-games-context';
import { createMemo, createSignal, Show, untrack } from 'solid-js';
import { useAnalysisNotebook } from './analysis-notebook';
import { NotebookError } from './analysis-notebook-view';
import type { AnalysisSource } from './companion-analysis';
import { RehearsalBoard } from './companion-rehearsal-view';
import { readDueGames } from './notebook-queue';
import { nextRehearsal } from './notebook-recall';
import type { GameHistoryRecord } from './use-game-records';

type Queue = Awaited<ReturnType<typeof readDueGames>>;
type Scope = {
  owner: string;
  gameId: string;
  kv: Kv;
  records: readonly GameHistoryRecord[];
};

type StartPractice = (record: GameHistoryRecord) => void;

function PracticeRound(props: {
  round: NonNullable<ReturnType<typeof nextRehearsal>>;
  book: ReturnType<typeof useAnalysisNotebook>;
  source: AnalysisSource;
  scope: Scope;
  start: StartPractice;
  exit: () => void;
}) {
  const finished = () =>
    props.round.complete() &&
    !props.round.assisted() &&
    !props.book.pending() &&
    !props.book.error();
  return (
    <>
      <RehearsalBoard
        source={props.source}
        round={props.round}
        exit={props.exit}
        archive
        saving={props.book.pending()}
      />
      <Show when={finished()}>
        <NextPractice scope={props.scope} start={props.start} />
      </Show>
    </>
  );
}

type PracticeGameProps = {
  start: StartPractice;
  scope: Scope;
  record: GameHistoryRecord;
  saving: (value: boolean) => void;
  exit: () => void;
};

function usePracticeSource(scope: Scope, record: GameHistoryRecord) {
  const games = useTurnGames();
  const presentation = useGamePresentation();
  return createMemo((): AnalysisSource | undefined => {
    const rules = games.turnsForPosition(record.position);
    if (!rules || rules.id !== scope.gameId || rules.hands || rules.setup)
      return undefined;
    return {
      rules,
      moves: record.moves,
      game: presentation(record.position),
      viewer:
        record.participants.find((seat) => seat.person === scope.owner)?.side ??
        null,
      suggest: () => null,
    };
  });
}

function PracticeGame(props: PracticeGameProps) {
  const { scope, record } = untrack(() => ({
    scope: props.scope,
    record: props.record,
  }));
  const source = usePracticeSource(scope, record);
  const time = useClockContext();
  const book = useAnalysisNotebook(
    scope.owner,
    JSON.stringify([scope.gameId, record.id])
  );
  createSteadyEffect(
    () => book.ready() && book.pending(),
    (pending) => {
      props.saving(pending);
    }
  );
  return (
    <Show when={source()} keyed fallback={<Unavailable exit={props.exit} />}>
      {(active) => (
        <>
          <NotebookError book={book} />
          <Show when={!book.error() && !book.ready()}>
            <Loading scope="page" />
          </Show>
          <Show when={book.ready()}>
            {(_ready) => {
              const round = untrack(() =>
                nextRehearsal(active, book, () => time.clock.now())
              );
              return round ? (
                <PracticeRound
                  source={active}
                  round={round}
                  exit={props.exit}
                  book={book}
                  scope={scope}
                  start={props.start}
                />
              ) : (
                <Unavailable exit={props.exit} />
              );
            }}
          </Show>
        </>
      )}
    </Show>
  );
}

function Unavailable(props: { exit: () => void }) {
  return (
    <>
      <Narrative purpose="metadata" update="event">
        <Trans>
          This exercise is no longer available. Refresh your practice list.
        </Trans>
      </Narrative>
      <Action
        purpose="primary"
        label={<Trans>Refresh practice list</Trans>}
        run={props.exit}
      />
    </>
  );
}

function useQueue(scope: Scope) {
  const time = useClockContext();
  const [refresh, change] = createSignal(0);
  const [queue, update] = createSignal<Queue>();
  const retry = () => change((version) => version + 1);
  createSteadyEffect(
    () => ({ refresh: refresh(), clock: time.clock, timers: time.timers }),
    ({ clock, timers }) => {
      let cancelled = false;
      let clear = () => {};
      update(undefined);
      const ids = scope.records.map((record) => record.id);
      void readDueGames(scope.kv, {
        timers,
        owner: scope.owner,
        gameId: scope.gameId,
        ids,
        now: clock.now(),
        cancelled: () => cancelled,
      }).then((result) => {
        if (cancelled) return;
        update(result);
        if (!Number.isFinite(result.next)) return;
        const timer = timers.setTimeout(
          retry,
          Math.max(1, Math.min(result.next - clock.now(), 86_400_000))
        );
        clear = () => timers.clearTimeout(timer);
      });
      return () => {
        cancelled = true;
        clear();
      };
    }
  );
  return { queue, retry };
}

function ReviewTime(props: { at: number }) {
  const { i18n } = useLingui();
  const formatted = () =>
    dateTimeFormat(i18n().locale, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(props.at);
  return <>{formatted()}</>;
}

function PracticeEmpty(props: { next: number; finished?: boolean }) {
  return (
    <Narrative
      purpose="metadata"
      update="event"
      testId={
        props.finished ? 'history-practice-finished' : 'history-practice-empty'
      }
    >
      <Show
        when={Number.isFinite(props.next)}
        fallback={
          <Trans>
            No exercises due. To schedule a review, analyze a game, save a line
            and rehearse a side.
          </Trans>
        }
      >
        <Trans>
          All caught up. Next review on this device ·{' '}
          <ReviewTime at={props.next} />
        </Trans>
      </Show>
    </Narrative>
  );
}

function NextPractice(props: { scope: Scope; start: StartPractice }) {
  const scope = untrack(() => props.scope);
  const { queue } = useQueue(scope);
  const next = createMemo(() => {
    const first = queue()?.games[0];
    return first && scope.records.find((record) => record.id === first.id);
  });
  return (
    <>
      <Show when={next()} keyed>
        {(record) => (
          <Action
            purpose="primary"
            label={<Trans>Next due exercise</Trans>}
            run={() => props.start(record)}
            dataSet={{ testid: 'history-practice-next' }}
          />
        )}
      </Show>
      <Show when={queue()}>
        {(result) => (
          <Show when={!result().failed && !result().games.length}>
            <PracticeEmpty next={result().next} finished />
          </Show>
        )}
      </Show>
    </>
  );
}

function wrappedIndex(offset: number, count: number): number {
  return count > 0 ? offset % count : 0;
}

function indexRecords(rows: Scope['records']) {
  const records = new Map<string, GameHistoryRecord>();
  for (const row of rows) {
    if (!records.has(row.id)) records.set(row.id, row);
  }
  return records;
}

type QueueStartProps = {
  result: Queue;
  scope: Scope;
  start: StartPractice;
};

function QueueStart(props: QueueStartProps) {
  const [offset, setOffset] = createSignal(0);
  const count = createMemo(() =>
    props.result.games.reduce((sum, game) => sum + game.count, 0)
  );
  const byId = createMemo(() => indexRecords(props.scope.records));
  const games = () => props.result.games.length;
  const index = () => wrappedIndex(offset(), games());
  const record = () => {
    const current = props.result.games[index()];
    return current && byId().get(current.id);
  };
  return (
    <Show when={record()} keyed>
      {(current) => (
        <>
          <Narrative purpose="metadata" update="event">
            <Plural
              value={count()}
              one="# exercise due"
              other="# exercises due"
            />{' '}
            ·{' '}
            <Trans>
              Game {index() + 1} of {games()}
            </Trans>
          </Narrative>
          <Show
            when={
              current.endedAt && Number.isFinite(Date.parse(current.endedAt))
            }
          >
            <Narrative purpose="metadata">
              <Trans>
                Played on <ReviewTime at={Date.parse(current.endedAt ?? '')} />
              </Trans>
            </Narrative>
          </Show>
          <Action
            purpose="primary"
            label={<Trans>Start practice</Trans>}
            run={() => props.start(current)}
            dataSet={{ testid: 'history-practice-start' }}
          />
          <Show when={games() > 1}>
            <Action
              purpose="alternative"
              label={<Trans>Choose next game</Trans>}
              run={() => setOffset(index() + 1)}
              dataSet={{ testid: 'history-practice-skip' }}
            />
          </Show>
        </>
      )}
    </Show>
  );
}

function PracticeList(props: { scope: Scope; start: StartPractice }) {
  const scope = untrack(() => props.scope);
  const { queue, retry } = useQueue(scope);
  return (
    <Show when={queue()} fallback={<Loading scope="page" />}>
      {(result) => (
        <>
          <Narrative purpose="metadata">
            <Trans>
              Saved lines on this device from loaded games, oldest due exercise
              first.
            </Trans>
          </Narrative>
          <Show when={result().failed > 0}>
            <Narrative purpose="metadata" update="event">
              <Trans>Some saved lines couldn’t be read.</Trans>
            </Narrative>
            <Action
              purpose="primary"
              label={<Trans>Try again</Trans>}
              run={retry}
            />
          </Show>
          <Show when={!result().games.length && !result().failed}>
            <PracticeEmpty next={result().next} />
          </Show>
          <Show when={result().games.length}>
            <QueueStart result={result()} start={props.start} scope={scope} />
          </Show>
        </>
      )}
    </Show>
  );
}

function PracticeSession(props: { scope: Scope; close: () => void }) {
  const [selected, select] = createSignal<{ record: GameHistoryRecord }>();
  const start: StartPractice = (record) => select({ record });
  const [saving, setSaving] = createSignal(false);
  return (
    <Surface
      purpose="review"
      visible
      pending={saving()}
      title={<Trans>Practice saved lines</Trans>}
      onClose={props.close}
      closeDataSet={{ testid: 'history-practice-close' }}
    >
      <Section purpose="workflow">
        <Show
          when={selected()}
          keyed
          fallback={<PracticeList scope={props.scope} start={start} />}
        >
          {({ record }) => (
            <PracticeGame
              start={start}
              scope={props.scope}
              record={record}
              saving={setSaving}
              exit={() => select(undefined)}
            />
          )}
        </Show>
      </Section>
    </Surface>
  );
}

export function HistoryPractice(props: {
  records: readonly GameHistoryRecord[];
}) {
  const kv = useKvOptional();
  const owner = useMyId();
  const games = useTurnGames();
  const presentation = useGamePresentation();
  const eligible = createMemo(() => {
    if (!kv || !owner()) return;
    const records = props.records.filter(
      (record) => record.result !== 'aborted' && record.moves.length
    );
    const first = records[0];
    if (!first) return;
    const rules = games.turnsForPosition(first.position);
    if (
      !rules ||
      rules.hands ||
      rules.setup ||
      !presentation(first.position).companion
    )
      return;
    return { kv, owner: owner(), gameId: rules.id, records };
  });
  const key = createMemo(() => {
    const scope = eligible();
    return scope && JSON.stringify([scope.owner, scope.gameId]);
  });
  return (
    <Show when={key()} keyed>
      {(_key) => <PracticeButton scope={eligible} />}
    </Show>
  );
}

/** Practices the saved moves that are due again from past games. */
export function PracticeButton(props: { scope: () => Scope | undefined }) {
  const [session, open] = createSignal<Scope>();
  return (
    <>
      <Action
        purpose="alternative"
        label={<Trans>Practice saved lines</Trans>}
        opens="dialog"
        run={() => open(props.scope())}
        dataSet={{ testid: 'history-practice-open' }}
      />
      <Show when={session()} keyed>
        {(value) => (
          <PracticeSession scope={value} close={() => open(undefined)} />
        )}
      </Show>
    </>
  );
}
