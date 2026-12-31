import { t } from '@lingui/core/macro';
import { useClock } from '@platform/clock-client/solid';
import { Trans } from '@platform/lingui-solid-client/macro';
import type { PracticeLine } from '@platform/turn-game-shared/game-presentation';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Field } from '@platform/ui-semantic-client/semantic-field';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Activity } from '@platform/ui-semantic-client/semantic-session';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, onCleanup, Show } from 'solid-js';
import {
  type Copies,
  oneExport,
  openCopies,
  PAGE_SIZE,
} from './lichess-copies';
import { useLichessDownload } from './lichess-download';
import {
  type ImportResult,
  importLichess,
  type LocalGame,
  type PgnReader,
  parseLichessGame,
} from './lichess-import';

type ReviewProps = {
  readonly reader: PgnReader;
  readonly Review: (props: {
    review: PracticeLine;
    onExit: () => void;
  }) => JSX.Element;
};

type ViewProps = ReviewProps & {
  readonly request: (user: string, signal: AbortSignal) => Promise<Response>;
  readonly open: () => Promise<Copies>;
};

function summary(result: ImportResult) {
  switch (result.outcome) {
    case 'missing':
      return t`Username not found. Check the spelling. The account may also be closed.`;
    case 'unavailable':
      return t`Lichess can’t share these games. The account may be private or closed.`;
    case 'limited':
      return t`Lichess asked us to pause. Wait at least a minute before trying again.`;
    case 'interrupted':
      return t`Connection interrupted. Saved games are safe. Import again to fill in missing games.`;
    case 'stopped':
      return t`Import stopped. You can import again without adding duplicates.`;
    case 'busy':
      return t`Another import is running. Wait for it to finish.`;
    case 'storage':
      return t`Couldn’t save on this device. Check available space and site storage permissions.`;
    case 'complete':
      return result.added +
        result.duplicates +
        result.unsupported +
        result.invalid
        ? t`Import complete.`
        : t`No finished public games found.`;
  }
}

function Report(props: { result: ImportResult }) {
  return (
    <Section purpose="sequence">
      <Narrative purpose="instruction" update="event">
        {summary(props.result)}
      </Narrative>
      <Show when={props.result.added || props.result.duplicates}>
        <Narrative purpose="annotation">
          <Trans>
            {props.result.added} added · {props.result.duplicates} already here
          </Trans>
        </Narrative>
      </Show>
      <Show when={props.result.unsupported}>
        <Narrative purpose="annotation">
          <Trans>
            Skipped {props.result.unsupported} games with other variants.
          </Trans>
        </Narrative>
      </Show>
      <Show when={props.result.invalid}>
        <Narrative purpose="annotation">
          <Trans>
            Skipped {props.result.invalid} incomplete, invalid or overlong
            games.
          </Trans>
        </Narrative>
      </Show>
    </Section>
  );
}

function GameRow(props: {
  game: LocalGame;
  reader: PgnReader;
  review: (game: LocalGame) => void;
}) {
  const tags = createMemo(() => props.reader.pgnHeader(props.game.pgn)?.tags);
  const white = () => tags()?.get('White');
  const black = () => tags()?.get('Black');
  const result = () => tags()?.get('Result');
  const day = () =>
    new Date(props.game.createdAt)
      .toISOString()
      .slice(0, 10)
      .replaceAll('-', '‑');
  return (
    <Entry
      behavior="open"
      topic="gameHistory"
      title={
        <Trans>
          {white()} vs {black()}
        </Trans>
      }
      description={<Trans>Imported from Lichess · {day()}</Trans>}
      value={result()}
      run={() => props.review(props.game)}
    />
  );
}

function useCopies(open: ViewProps['open']) {
  const [store, setStore] = createSignal<Copies>();
  const [games, setGames] = createSignal<LocalGame[]>([]);
  const [total, setTotal] = createSignal(0);
  const [offset, setOffset] = createSignal(0);
  const [error, setError] = createSignal(false);
  let disposed = false;
  let version = 0;
  onCleanup(() => {
    disposed = true;
    store()?.close();
  });
  async function load(start: number) {
    const id = ++version;
    try {
      const db = store() ?? (await open());
      if (disposed) return db.close();
      setStore(db);
      const page = await db.page(start);
      if (id !== version || disposed) return;
      setGames(page.games);
      setTotal(page.total);
      setOffset(start);
      setError(false);
    } catch {
      setError(true);
    }
  }
  queueMicrotask(() => void load(0));
  return {
    store,
    games,
    total,
    offset,
    load,
    error,
    fail: () => setError(true),
  };
}

function useDownload(props: ViewProps, copies: ReturnType<typeof useCopies>) {
  const clock = useClock();
  const [result, setResult] = createSignal<ImportResult>();
  const [active, run] = createSignal<AbortController>();
  const [count, setCount] = createSignal(0);
  onCleanup(() => active()?.abort());
  async function download(db: Copies, name: string) {
    const controller = new AbortController();
    run(controller);
    setResult(undefined);
    setCount(0);
    try {
      const done = await oneExport(() =>
        importLichess(
          {
            ...db,
            reader: props.reader,
            now: () => clock.now(),
            request: (signal) => props.request(name, signal),
          },
          controller.signal,
          (processed) => {
            setCount(processed);
            if (
              copies.offset() === 0 &&
              (processed === 1 || processed % 25 === 0)
            )
              void copies.load(0);
          }
        )
      );
      await copies.load(0);
      setResult(done);
    } catch {
      copies.fail();
    } finally {
      run(undefined);
    }
  }
  return { active, result, count, download, reset: () => setResult(undefined) };
}

function useImport(props: ViewProps) {
  const copies = useCopies(props.open);
  const task = useDownload(props, copies);
  const [user, setUser] = createSignal('');
  const [review, show] = createSignal<PracticeLine>();
  const [confirm, ask] = createSignal(false);
  const valid = () => /^[a-zA-Z0-9_-]{2,30}$/.test(user().trim());
  async function start() {
    const db = copies.store();
    if (!db || task.active() || !valid()) return;
    ask(false);
    await task.download(db, user().trim());
  }
  async function clear() {
    ask(false);
    try {
      await copies.store()?.clear();
      task.reset();
      await copies.load(0);
    } catch {
      copies.fail();
    }
  }
  return {
    ...task,
    reader: props.reader,
    user,
    setUser,
    review,
    confirm,
    ask,
    valid,
    show,
    start,
    copies,
    clear,
  };
}
type History = ReturnType<typeof useImport>;

function ImportForm(props: { history: History }) {
  const { user, setUser, active, count, valid, result, copies, start } =
    props.history;
  return (
    <Section purpose="form">
      <Field
        meaning="text"
        label={t`Lichess username`}
        value={user()}
        onEdit={setUser}
        onSubmit={() => void start()}
        disabled={!!active()}
        limit={30}
        invalid={!!user() && !valid()}
        error={
          user() && !valid()
            ? t`Enter a username without spaces or a link.`
            : undefined
        }
        help={t`Standard chess only. Copies stay on this device and never count toward ratings, rankings, streaks or achievements.`}
      />
      <Show when={active()}>
        <Narrative purpose="instruction">
          <Trans>Checking games… {count()} processed</Trans>
        </Narrative>
      </Show>
      <Show when={result()} keyed>
        {(done) => <Report result={done} />}
      </Show>
      <Show when={copies.error()}>
        <Narrative purpose="instruction" update="event">
          <Trans>
            Couldn’t open the games on this device. Check site storage
            permissions.
          </Trans>
        </Narrative>
        <Action
          purpose="support"
          label={t`Try again`}
          run={() => void copies.load(0)}
        />
      </Show>
    </Section>
  );
}

function HistoryTools(props: { history: History }) {
  const { copies, active, confirm, ask, clear } = props.history;
  return (
    <Section purpose="tools">
      <Show when={copies.offset() > 0}>
        <Action
          purpose="alternative"
          label={t`Newer games`}
          run={() => void copies.load(copies.offset() - PAGE_SIZE)}
        />
      </Show>
      <Show when={copies.offset() + PAGE_SIZE < copies.total()}>
        <Action
          purpose="alternative"
          label={t`Older games`}
          run={() => void copies.load(copies.offset() + PAGE_SIZE)}
        />
      </Show>
      <Show when={!active()}>
        <Show
          when={confirm()}
          fallback={
            <Action
              purpose="support"
              label={t`Remove copies`}
              run={() => ask(true)}
            />
          }
        >
          <Action
            purpose="alternative"
            label={t`Keep games`}
            run={() => ask(false)}
          />
          <Action
            purpose="request-removal"
            label={t`Remove all Lichess copies from this device`}
            run={() => void clear()}
          />
        </Show>
      </Show>
    </Section>
  );
}

function DeviceGames(props: { history: History }) {
  const { copies, show } = props.history;
  function replay(game: LocalGame) {
    const parsed = parseLichessGame(props.history.reader, game.pgn);
    if (typeof parsed === 'string') {
      copies.fail();
      return;
    }
    const { white, black, result, line } = parsed;
    show({
      ...line,
      title: t`Imported from Lichess`,
      explanation: t`${white} vs ${black} · ${result}`,
    });
  }

  return (
    <Show when={copies.total()}>
      <Collection
        scope="topic"
        title={<Trans>On this device · {copies.total()}</Trans>}
        summary={
          <Trans>Open a game to replay it or try a different move.</Trans>
        }
      >
        <For each={copies.games()} keyed={(game) => game.id}>
          {(game) => (
            <GameRow
              reader={props.history.reader}
              game={game()}
              review={replay}
            />
          )}
        </For>
      </Collection>
      <HistoryTools history={props.history} />
    </Show>
  );
}

export function LichessHistoryView(props: ViewProps): JSX.Element {
  const history = useImport(props);
  const { review, active, valid, copies, start, show } = history;
  return (
    <Show
      when={review()}
      keyed
      fallback={
        <Activity
          purpose="task"
          title={<Trans>Lichess history</Trans>}
          route="lichess-history"
          description={
            <Trans>
              Copy public games from any username. This doesn’t verify account
              ownership.
            </Trans>
          }
          decision={
            <Show
              when={active()}
              keyed
              fallback={
                <Action
                  purpose="primary"
                  label={t`Import games`}
                  disabled={!valid() || !copies.store()}
                  run={() => void start()}
                />
              }
            >
              {(controller) => (
                <Action
                  purpose="alternative"
                  label={t`Stop import`}
                  run={() => controller.abort()}
                />
              )}
            </Show>
          }
        >
          <ImportForm history={history} />
          <DeviceGames history={history} />
        </Activity>
      }
    >
      {(line) => <props.Review review={line} onExit={() => show(undefined)} />}
    </Show>
  );
}

export function LichessHistory(props: ReviewProps): JSX.Element {
  return (
    <LichessHistoryView
      Review={props.Review}
      reader={props.reader}
      open={openCopies}
      request={useLichessDownload()}
    />
  );
}
