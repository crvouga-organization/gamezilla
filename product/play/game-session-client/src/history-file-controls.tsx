import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import { isTurnRules } from '@platform/turn-game-shared/game-capabilities';
import type {
  GamePresentation,
  PortableGame,
} from '@platform/turn-game-shared/game-presentation';
import type { GamePositionRules } from '@platform/turn-game-shared/game-rules';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Destination,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import {
  Field,
  ResponseField,
} from '@platform/ui-semantic-client/semantic-field';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Alert } from '@platform/ui-semantic-client/semantic-state';
import { useMyId } from '@product/auth-client/use-current-user';
import { SourceMaterial } from '@product/game-board-ui-client/composition';
import {
  useGamePresentation,
  useTurnGames,
} from '@product/turn-game-client/turn-games-context';
import { createMemo, createSignal, onCleanup, Show } from 'solid-js';
import {
  FILE_LIMIT,
  GAME_LIMIT,
  historyFile,
  openHistoryFile,
  splitArchive,
} from './history-files';
import {
  type GameHistoryRecord,
  useDeviceGameRecords,
  type useGameRecords,
} from './use-game-records';

type Download = {
  game: GamePresentation;
  rows: readonly PortableGame[];
  single?: boolean;
};

export function DownloadGames(props: Download) {
  const format = () => (props.game.historyPgn ? 'PGN' : 'JSONL');
  const href = createMemo(() => {
    const text = historyFile(props.game, props.rows);
    const type = props.game.historyPgn
      ? 'application/x-chess-pgn'
      : 'application/x-ndjson';
    if (typeof URL.createObjectURL !== 'function')
      return 'data:' + type + ',' + encodeURIComponent(text);
    const url = URL.createObjectURL(new Blob([text], { type }));
    onCleanup(() => URL.revokeObjectURL(url));
    return url;
  });
  return (
    <Destination
      purpose="download"
      href={href()}
      file={
        props.game.id +
        (props.single ? '-game.' : '-history.') +
        format().toLowerCase()
      }
      testId={props.single ? 'replay-download' : 'history-download'}
    >
      {props.single
        ? t`Download game · ${format()}`
        : t`Download all my games · ${format()}`}
    </Destination>
  );
}

type Model = ReturnType<typeof useGameRecords>;
function PersonalDownload(props: { game: GamePresentation; model: Model }) {
  const owner = useMyId();
  const mine = createMemo(() =>
    props.model
      .records()
      .filter(
        (row) => owner() && row.participants.some((p) => p.person === owner())
      )
  );
  return (
    <Show when={mine().length}>
      <Section purpose="unit">
        <DownloadGames game={props.game} rows={mine()} />
        <Narrative
          purpose="metadata"
          testId="history-download-summary"
        >{t`${props.game.name()} games on this device · ${mine().length}. Names and private choices stay out of the file.`}</Narrative>
      </Section>
    </Show>
  );
}

function DeviceArchive(props: { game: GamePresentation }) {
  const local = useDeviceGameRecords(() => props.game.id);
  return (
    <Show
      when={!local.isLoading() && !local.hasMore()}
      fallback={
        <Narrative purpose="metadata" update="event">
          <Trans>Reading games on this device…</Trans>
        </Narrative>
      }
    >
      <PersonalDownload game={props.game} model={local} />
    </Show>
  );
}

function createFileDraft() {
  const [text, write] = createSignal('');
  const [name, select] = createSignal<string | null>(null);
  const [number, choose] = createSignal('1');
  const [expanded, toggle] = createSignal(false);
  const [error, fail] = createSignal(false);
  const [reading, busy] = createSignal(false);
  let generation = 0;
  onCleanup(() => {
    generation++;
  });
  function edit(value: string, file: string | null = null) {
    generation++;
    busy(false);
    fail(false);
    select(file);
    choose('1');
    write(value);
  }
  async function load(file: File | null) {
    if (!file) return;
    edit('', file.name);
    const current = generation;
    if (file.size > FILE_LIMIT) {
      fail(true);
      return;
    }
    busy(true);
    try {
      const source = await file.text();
      if (current !== generation) return;
      if (!source.trim()) fail(true);
      else write(source);
    } catch {
      if (current === generation) fail(true);
    } finally {
      if (current === generation) busy(false);
    }
  }
  return {
    text,
    name,
    number,
    choose,
    expanded,
    toggle,
    error,
    fail,
    reading,
    edit,
    load,
  };
}

type ImportProps = {
  game: GamePresentation;
  rules: GamePositionRules;
  draft: ReturnType<typeof createFileDraft>;
  open: (record: GameHistoryRecord) => void;
};

function FileSource(props: Pick<ImportProps, 'draft'> & { pgn: boolean }) {
  const draft = props.draft;
  return (
    <>
      <SourceMaterial
        label={props.pgn ? t`PGN file` : t`JSON Lines file`}
        formats={props.pgn ? '.pgn,.txt' : '.jsonl,.txt'}
        selected={draft.name()}
        select={(file) => {
          void draft.load(file);
        }}
        guidance={
          <Trans>Up to 8 MiB. Opened here without uploading or saving.</Trans>
        }
      />
      <Show when={props.pgn && !draft.name()}>
        <ResponseField
          meaning="description"
          accessibleName={t`Paste PGN`}
          placeholder={t`Paste PGN`}
          value={draft.text()}
          limit={GAME_LIMIT + 1}
          onEdit={(value) => draft.edit(value)}
          testId="history-pgn"
        />
      </Show>
      <Show when={draft.name()}>
        <Action
          purpose="support"
          label={t`Clear file`}
          run={() => draft.edit('')}
        />
      </Show>
    </>
  );
}

function OpenGame(props: ImportProps) {
  const draft = props.draft;
  const pgn = () => !!props.game.historyPgn;
  const items = createMemo(() => splitArchive(draft.text(), props.game));
  const open = () => {
    const source = items()[Number(draft.number()) - 1];
    const row = source && openHistoryFile(props.game, props.rules, source);
    if (row) {
      draft.fail(false);
      props.open(row);
    } else draft.fail(true);
  };
  return (
    <Section purpose="form">
      <Action
        purpose="alternative"
        dataSet={{ testid: 'history-open' }}
        label={pgn() ? t`Open a file or paste PGN` : t`Open a game file`}
        expanded={draft.expanded()}
        run={() => draft.toggle(!draft.expanded())}
      />
      <Show when={draft.expanded()}>
        <FileSource draft={draft} pgn={pgn()} />
        <Show when={items().length > 1}>
          <Field
            meaning="number"
            label={t`Game number (1–${items().length})`}
            value={draft.number()}
            onEdit={(value) => {
              draft.choose(value);
              draft.fail(false);
            }}
          />
        </Show>
        <Show when={draft.error()}>
          <Alert
            severity="warning"
            dataSet={{ testid: 'history-file-error' }}
          >{t`Could not open this game. Check the file size, game number and format for ${props.game.name()}.`}</Alert>
        </Show>
        <Action
          purpose="alternative"
          label={
            draft.reading()
              ? t`Reading file…`
              : isTurnRules(props.rules)
                ? t`Replay game`
                : t`View result`
          }
          disabled={draft.reading() || !draft.text().trim()}
          run={open}
          dataSet={{ testid: 'history-file-replay' }}
        />
      </Show>
    </Section>
  );
}

function HistoryFiles(props: ImportProps & { model: Model }) {
  const [all, prepare] = createSignal(false);
  return (
    <Section purpose="sequence">
      <Show
        when={
          props.model.isLoading() ||
          props.model.hasMore() ||
          props.model.bookmarks.active()
        }
        fallback={<PersonalDownload game={props.game} model={props.model} />}
      >
        <Show
          when={all()}
          fallback={
            <Action
              purpose="alternative"
              dataSet={{ testid: 'history-prepare' }}
              label={t`Prepare all my games on this device`}
              run={() => prepare(true)}
            />
          }
        >
          <DeviceArchive game={props.game} />
        </Show>
        <Narrative purpose="metadata">
          <Trans>
            For games from other devices, load older games in history first.
          </Trans>
        </Narrative>
      </Show>
      <OpenGame
        draft={props.draft}
        rules={props.rules}
        game={props.game}
        open={props.open}
      />
    </Section>
  );
}

export function useHistoryFiles(
  gameId: () => string,
  model: Model,
  open: ImportProps['open']
) {
  const draft = createFileDraft();
  const games = useTurnGames();
  const presentation = useGamePresentation();
  const rules = () => games.byId(gameId());
  return () => (
    <HistoryFiles
      game={presentation(rules().initial())}
      rules={rules()}
      model={model}
      draft={draft}
      open={open}
    />
  );
}
