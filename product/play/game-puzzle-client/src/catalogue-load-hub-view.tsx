import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Action,
  useOperation,
} from '@platform/ui-semantic-client/semantic-action';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Loading } from '@platform/ui-semantic-client/semantic-state';

import type { JSX } from '@solidjs/web';
import { createMemo, Match, Show, Switch } from 'solid-js';
import type {
  CatalogueLoadCopy,
  CatalogueLoadJob,
} from './catalogue-load-client';
import {
  type CatalogueLoadCommand,
  type CatalogueLoadLink,
  type CatalogueLoadStage,
  type CatalogueStartBlock,
  catalogueLoadCommand,
} from './catalogue-load-places';
import {
  CatalogueLoadResultView,
  useCatalogueFormat,
} from './catalogue-load-result-view';
import type { CatalogueSourceView } from './catalogue-load-view';

export type CatalogueLoadHubProps = {
  readonly copy: CatalogueLoadCopy;
  readonly stage: CatalogueLoadStage;
  readonly link: CatalogueLoadLink;
  /** The puzzles available to solvers; `null` until a load reported it. */
  readonly pool: number | null;
  /** The latest load; `null` when none has run or is known. */
  readonly job: CatalogueLoadJob | null;
  readonly source: CatalogueSourceView;
  readonly onOpenSource: () => void;
  /** Checks again whether the file is saved. */
  readonly onRecheck: () => void;
  readonly onStart: () => Promise<void>;
  readonly onAskStop: () => void;
};

function SourceValue(props: { source: CatalogueSourceView }): JSX.Element {
  return (
    <Switch fallback={<Trans>Not checked</Trans>}>
      <Match when={props.source.status === 'checking'}>
        <Trans>Checking…</Trans>
      </Match>
      <Match when={props.source.status === 'check-failed'}>
        <Trans>Could not check</Trans>
      </Match>
      <Match when={props.source.status === 'saved'}>
        {props.source.filename}
      </Match>
      <Match when={props.source.status === 'missing'}>
        <Trans>None saved</Trans>
      </Match>
      <Match when={props.source.status === 'chosen'}>
        <Trans>Not saved yet</Trans>
      </Match>
      <Match when={props.source.status === 'uploading'}>
        <Trans>Saving…</Trans>
      </Match>
    </Switch>
  );
}

function StartBlock(props: {
  blocked: CatalogueStartBlock;
  sourceName: string;
  checkFailed: boolean;
}): JSX.Element {
  return (
    <Switch>
      <Match when={props.blocked === 'connecting'}>
        <Narrative
          purpose="metadata"
          dataSet={{ testid: 'puzzle-load-blocked', reason: props.blocked }}
        >
          <Trans>Connecting to puzzle status…</Trans>
        </Narrative>
      </Match>
      <Match when={props.blocked === 'offline'}>
        <Narrative
          purpose="metadata"
          dataSet={{ testid: 'puzzle-load-blocked', reason: props.blocked }}
        >
          <Trans>Loading can start once you are back online.</Trans>
        </Narrative>
      </Match>
      <Match when={props.blocked === 'checking'}>
        <Narrative
          purpose="metadata"
          dataSet={{ testid: 'puzzle-load-blocked', reason: props.blocked }}
        >
          <Trans>Checking for the saved {props.sourceName} first.</Trans>
        </Narrative>
      </Match>
      <Match when={props.blocked === 'no-source'}>
        <Narrative
          purpose="metadata"
          dataSet={{ testid: 'puzzle-load-blocked', reason: props.blocked }}
        >
          <Show
            when={props.checkFailed}
            fallback={
              <Trans>Save a {props.sourceName} before loading puzzles.</Trans>
            }
          >
            <Trans>Could not check for a saved {props.sourceName}.</Trans>
          </Show>
        </Narrative>
      </Match>
    </Switch>
  );
}

type HubCommandProps = {
  command: CatalogueLoadCommand;
  sourceName: string;
  checkFailed: boolean;
  lastFailed: boolean;
  loadedBefore: boolean;
  onOpenSource: () => void;
  onRecheck: () => void;
  onStart: () => Promise<void>;
  onAskStop: () => void;
};

type StartLoad = ReturnType<typeof useStartLoad>;

function useStartLoad(props: HubCommandProps) {
  const { t } = useLingui();
  return useOperation({
    operation: () => props.onStart(),
    get disabled() {
      return props.command.kind !== 'start' || props.command.blocked !== null;
    },
    labels: {
      get idle() {
        return props.loadedBefore ? t`Load again` : t`Start loading`;
      },
      get loading() {
        return t`Starting load…`;
      },
      get error() {
        return t`Couldn't start loading`;
      },
    },
  });
}

function StartNotices(props: {
  blocked: CatalogueStartBlock | null;
  sourceName: string;
  checkFailed: boolean;
}): JSX.Element {
  return (
    <Show when={props.blocked} keyed>
      {(reason) => (
        <StartBlock
          blocked={reason}
          sourceName={props.sourceName}
          checkFailed={props.checkFailed}
        />
      )}
    </Show>
  );
}

function SourceButtons(props: {
  blocked: CatalogueStartBlock | null;
  sourceName: string;
  checkFailed: boolean;
  onOpenSource: () => void;
  onRecheck: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <>
      <Show when={props.blocked === 'no-source' && !props.checkFailed}>
        <Action
          purpose="primary"
          scope="step"
          label={t`Choose ${props.sourceName}`}
          run={() => props.onOpenSource()}
          dataSet={{ testid: 'puzzle-load-choose' }}
        />
      </Show>
      <Show when={props.checkFailed}>
        <Action
          purpose="primary"
          scope="step"
          label={t`Check again`}
          run={() => props.onRecheck()}
          dataSet={{ testid: 'puzzle-load-recheck' }}
        />
      </Show>
    </>
  );
}

function StartOrStopButton(props: {
  start: StartLoad;
  command: CatalogueLoadCommand;
  loadedBefore: boolean;
  lastFailed: boolean;
  onAskStop: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Show
      when={props.command.kind === 'stop'}
      fallback={
        <Action
          scope="step"
          purpose={
            props.command.blocked !== null ||
            (props.loadedBefore && !props.lastFailed)
              ? 'alternative'
              : 'primary'
          }
          operation={props.start}
          dataSet={{ testid: 'puzzle-load-start' }}
        />
      }
    >
      <Action
        scope="step"
        purpose="request-removal"
        label={t`Stop loading`}
        disabled={props.command.blocked !== null}
        run={() => props.onAskStop()}
        dataSet={{ testid: 'puzzle-load-stop' }}
      />
    </Show>
  );
}

function ReplaceSourceButton(props: {
  command: CatalogueLoadCommand;
  lastFailed: boolean;
  onOpenSource: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Show when={props.command.kind === 'start' && props.lastFailed}>
      <Action
        scope="step"
        purpose="alternative"
        label={t`Replace the file`}
        run={() => props.onOpenSource()}
        dataSet={{ testid: 'puzzle-load-replace' }}
      />
    </Show>
  );
}

function HubCommand(props: HubCommandProps): JSX.Element {
  const start = useStartLoad(props);
  const blocked = (): CatalogueStartBlock | null =>
    props.command.kind === 'start' ? props.command.blocked : null;
  return (
    <>
      <Section purpose="resultNotice">
        <StartNotices
          blocked={blocked()}
          sourceName={props.sourceName}
          checkFailed={props.checkFailed}
        />
      </Section>
      <Section purpose="actions">
        <SourceButtons
          blocked={blocked()}
          sourceName={props.sourceName}
          checkFailed={props.checkFailed}
          onOpenSource={props.onOpenSource}
          onRecheck={props.onRecheck}
        />
        <StartOrStopButton
          start={start}
          command={props.command}
          loadedBefore={props.loadedBefore}
          lastFailed={props.lastFailed}
          onAskStop={props.onAskStop}
        />
        <ReplaceSourceButton
          command={props.command}
          lastFailed={props.lastFailed}
          onOpenSource={props.onOpenSource}
        />
      </Section>
    </>
  );
}

function HubRows(props: {
  readonly catalogue: Pick<
    CatalogueLoadHubProps,
    'copy' | 'pool' | 'source' | 'onOpenSource'
  >;
}): JSX.Element {
  const format = useCatalogueFormat();
  return (
    <Collection scope="topic">
      <Entry
        behavior="read"
        topic="puzzleCatalog"
        title={<Trans>Available puzzles</Trans>}
        value={
          props.catalogue.pool === null
            ? '—'
            : format.count(props.catalogue.pool)
        }
        dataSet={{ testid: 'puzzle-load-pool' }}
      />
      <Entry
        behavior="open"
        topic="source"
        title={props.catalogue.copy.sourceName}
        description={<SourceValue source={props.catalogue.source} />}
        control={
          props.catalogue.source.status === 'checking' ? (
            <Loading scope="operation" announcedByParent />
          ) : undefined
        }
        run={() => props.catalogue.onOpenSource()}
        dataSet={{
          testid: 'puzzle-load-source',
          status: props.catalogue.source.status,
        }}
      />
    </Collection>
  );
}

function hubCommand(hub: CatalogueLoadHubProps): CatalogueLoadCommand {
  return catalogueLoadCommand({
    stage: hub.stage,
    link: hub.link,
    source: hub.source.status,
    saved: hub.source.filename !== null,
  });
}

function HubConnecting(): JSX.Element {
  return (
    <Loading
      scope="section"
      caption={<Trans>Connecting to puzzle status…</Trans>}
    />
  );
}

function useHubOpened(hub: CatalogueLoadHubProps): () => boolean {
  return createMemo(
    (before: boolean | undefined) =>
      before === true || hubCommand(hub).blocked !== 'connecting'
  );
}

/**
 * The hub's one command, for the screen's footer: start or stop the load,
 * choosing or replacing the file it needs, and why it cannot start yet.
 */
export function CatalogueLoadHubCommand(props: {
  hub: CatalogueLoadHubProps;
}): JSX.Element {
  const hub = props.hub;
  const opened = useHubOpened(hub);
  const command = createMemo(() => hubCommand(hub));
  return (
    <Show when={opened()}>
      <HubCommand
        command={command()}
        sourceName={hub.copy.sourceName}
        checkFailed={hub.source.status === 'check-failed'}
        lastFailed={hub.job?.status === 'failed'}
        loadedBefore={hub.job !== null && hub.job.status !== 'adding'}
        onOpenSource={hub.onOpenSource}
        onRecheck={hub.onRecheck}
        onStart={hub.onStart}
        onAskStop={hub.onAskStop}
      />
    </Show>
  );
}

/**
 * The loader's hub. With a latest load: how it stands and how far it is,
 * the pool and the shared file (a row that opens its own place), then the
 * load's figures. Before any load: the pool and the file. The command is
 * the screen's own ({@link CatalogueLoadHubCommand}).
 */
export function CatalogueLoadHubView(props: {
  hub: CatalogueLoadHubProps;
}): JSX.Element {
  const hub = props.hub;
  const opened = useHubOpened(hub);
  return (
    <Section purpose="chapter" testId="puzzle-load-hub">
      <Show when={opened()} fallback={<HubConnecting />}>
        <Show when={hub.job} fallback={<HubRows catalogue={hub} />}>
          {(job) => (
            <CatalogueLoadResultView job={job()}>
              <HubRows catalogue={hub} />
            </CatalogueLoadResultView>
          )}
        </Show>
      </Show>
    </Section>
  );
}
