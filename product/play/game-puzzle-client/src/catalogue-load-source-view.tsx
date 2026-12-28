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
import { Progress } from '@platform/ui-semantic-client/semantic-session';
import {
  Alert,
  Alerts,
  Loading,
} from '@platform/ui-semantic-client/semantic-state';
import { SourceMaterial } from '@product/game-board-ui-client/composition';
import type { JSX } from '@solidjs/web';
import { createMemo, dynamicComponent, Show } from 'solid-js';
import type {
  CatalogueLoadCopy,
  CatalogueSourceUpload,
} from './catalogue-load-client';
import type { CatalogueLoadLink } from './catalogue-load-places';
import { useCatalogueFormat } from './catalogue-load-result-view';
import type { CatalogueSourceView } from './catalogue-load-view';

export type CatalogueLoadSourceProps = {
  readonly copy: CatalogueLoadCopy;
  readonly link: CatalogueLoadLink;
  readonly source: CatalogueSourceView;
  readonly onSelectFile: (file: File | null) => void;
  readonly onSave: () => Promise<void>;
  readonly onRecheck: () => void;
  readonly onAskStop: () => void;
  /** Returns to the loader's hub, where loading starts. */
  readonly onDone: () => void;
};

function SourceUpload(props: {
  upload: CatalogueSourceUpload;
  sourceName: string;
}): JSX.Element {
  const { t } = useLingui();
  const format = useCatalogueFormat();
  const percent = () => Math.floor(props.upload.progress * 100);
  return (
    <Section purpose="feedback" testId="puzzle-source-saving">
      <Progress
        scope="job"
        state="active"
        name={t`Uploading ${props.sourceName}`}
        fraction={props.upload.progress}
        summary={
          <Trans>
            {format.count(percent())}% of the {props.sourceName} is uploaded so
            far. Keep this screen open until the upload finishes.
          </Trans>
        }
        dataSet={{ testid: 'puzzle-source-progress' }}
      />
    </Section>
  );
}

function useSourceSave(props: CatalogueLoadSourceProps) {
  const { t } = useLingui();
  return useOperation({
    operation: () => props.onSave(),
    get disabled() {
      return props.source.status !== 'chosen' || props.link === 'offline';
    },
    labels: {
      get idle() {
        return t`Upload ${props.copy.sourceName}`;
      },
      get loading() {
        return t`Uploading ${props.copy.sourceName}…`;
      },
      get error() {
        return t`Couldn't upload the ${props.copy.sourceName}`;
      },
    },
  });
}

function SourceMissingNotice(props: {
  source: CatalogueSourceView;
  sourceName: string;
}): JSX.Element {
  return (
    <Alert severity="neutral" dataSet={{ testid: 'puzzle-source-missing' }}>
      <Show
        when={props.source.chosen === null}
        fallback={
          <Trans>
            No {props.sourceName} is saved yet. Upload the chosen file to save
            it, then start loading its puzzles.
          </Trans>
        }
      >
        <Trans>
          No {props.sourceName} is saved yet. Choose one and upload it, then
          start loading its puzzles.
        </Trans>
      </Show>
    </Alert>
  );
}

function SourceChoice(props: {
  readonly catalogue: CatalogueLoadSourceProps;
}): JSX.Element {
  const FileLabel = dynamicComponent(() => props.catalogue.copy.fileLabel);
  const FileHint = dynamicComponent(() => props.catalogue.copy.fileHint);
  return (
    <>
      <SourceMissingNotice
        source={props.catalogue.source}
        sourceName={props.catalogue.copy.sourceName}
      />
      <SourceMaterial
        label={<FileLabel />}
        formats={props.catalogue.copy.fileAccept}
        selected={props.catalogue.source.chosen}
        guidance={<FileHint />}
        select={(file) => props.catalogue.onSelectFile(file)}
      />
    </>
  );
}

function SaveSource(props: {
  readonly catalogue: CatalogueLoadSourceProps;
}): JSX.Element {
  const save = useSourceSave(props.catalogue);
  return (
    <Action
      purpose="primary"
      scope="step"
      operation={save}
      dataSet={{ testid: 'puzzle-source-save' }}
    />
  );
}

function choosingFile(source: CatalogueSourceView): boolean {
  return source.status === 'missing' || source.status === 'chosen';
}

function SourceFiles(props: {
  source: CatalogueSourceView;
  sourceName: string;
}): JSX.Element {
  return (
    <Show
      when={
        props.source.filename !== null ||
        (!choosingFile(props.source) && props.source.chosen !== null)
      }
    >
      <Collection scope="topic">
        <Show when={props.source.filename} keyed>
          {(filename) => (
            <Entry
              behavior="read"
              topic="source"
              title={<Trans>Saved {props.sourceName}</Trans>}
              description={filename}
              dataSet={{ testid: 'puzzle-source-saved' }}
            />
          )}
        </Show>
        <Show
          when={
            props.source.filename === null &&
            !choosingFile(props.source) &&
            props.source.chosen
          }
          keyed
        >
          {(chosen) => (
            <Entry
              behavior="read"
              topic="source"
              title={<Trans>Chosen {props.sourceName}</Trans>}
              description={chosen}
              dataSet={{ testid: 'puzzle-source-chosen' }}
            />
          )}
        </Show>
      </Collection>
    </Show>
  );
}

function SourceCheck(props: {
  readonly catalogue: Pick<
    CatalogueLoadSourceProps,
    'source' | 'link' | 'copy'
  >;
}): JSX.Element {
  return (
    <>
      <Show
        when={
          props.catalogue.source.status === 'unknown' &&
          props.catalogue.link === 'offline'
        }
      >
        <Narrative
          purpose="metadata"
          dataSet={{ testid: 'puzzle-source-check-offline' }}
        >
          <Trans>
            Checking for the saved {props.catalogue.copy.sourceName} waits for
            the connection.
          </Trans>
        </Narrative>
      </Show>
      <Show when={props.catalogue.source.status === 'checking'}>
        <Loading
          scope="section"
          dataSet={{ testid: 'puzzle-source-checking' }}
          caption={
            <Trans>
              Checking for the saved {props.catalogue.copy.sourceName}…
            </Trans>
          }
        />
      </Show>
      <Show when={props.catalogue.source.checkError} keyed>
        {(error) => (
          <Alert severity="error" dataSet={{ testid: 'puzzle-source-error' }}>
            {error}
          </Alert>
        )}
      </Show>
    </>
  );
}

function SourceReady(props: {
  readonly catalogue: Pick<CatalogueLoadSourceProps, 'link' | 'copy'>;
}): JSX.Element {
  return (
    <Alert severity="neutral" dataSet={{ testid: 'puzzle-source-ready' }}>
      <Show
        when={props.catalogue.link === 'offline'}
        fallback={
          <Trans>
            The {props.catalogue.copy.sourceName} is saved. Choose Done to start
            loading its puzzles.
          </Trans>
        }
      >
        <Trans>
          The {props.catalogue.copy.sourceName} is saved. Loading its puzzles
          can start once you are back online.
        </Trans>
      </Show>
    </Alert>
  );
}

function SourceDone(props: {
  readonly catalogue: Pick<CatalogueLoadSourceProps, 'link' | 'onDone'>;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Action
      scope="step"
      purpose={props.catalogue.link === 'offline' ? 'alternative' : 'primary'}
      label={t`Done`}
      run={() => props.catalogue.onDone()}
      dataSet={{ testid: 'puzzle-source-done' }}
    />
  );
}

function StopUpload(props: { onAskStop: () => void }): JSX.Element {
  const { t } = useLingui();
  return (
    <Action
      scope="step"
      purpose="request-removal"
      label={t`Stop uploading`}
      run={() => props.onAskStop()}
      dataSet={{ testid: 'puzzle-load-stop' }}
    />
  );
}

function SourceRecheck(props: {
  readonly catalogue: Pick<CatalogueLoadSourceProps, 'link' | 'onRecheck'>;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Action
      scope="step"
      purpose="alternative"
      dataSet={{ testid: 'puzzle-source-recheck' }}
      label={t`Check for a saved file again`}
      disabled={props.catalogue.link === 'offline'}
      run={() => props.catalogue.onRecheck()}
    />
  );
}

function sourceOffers(source: CatalogueSourceView) {
  const saved = source.status === 'saved';
  const choosing = choosingFile(source);
  return {
    saved,
    choosing,
    stop: source.status === 'uploading' && source.upload?.stoppable === true,
    recheck: saved || choosing || source.status === 'check-failed',
  };
}

/**
 * What the source place can do next, for the screen's footer: go on with
 * the saved file, upload the chosen one, stop an upload, or check again.
 */
export function CatalogueLoadSourceCommand(props: {
  catalogue: CatalogueLoadSourceProps;
}): JSX.Element {
  const offers = createMemo(() => sourceOffers(props.catalogue.source));
  return (
    <Show when={offers().stop || offers().recheck}>
      <Section purpose="actions">
        <Show when={offers().saved}>
          <SourceDone catalogue={props.catalogue} />
        </Show>
        <Show when={offers().choosing}>
          <SaveSource catalogue={props.catalogue} />
        </Show>
        <Show when={offers().stop}>
          <StopUpload onAskStop={props.catalogue.onAskStop} />
        </Show>
        <Show when={offers().recheck}>
          <SourceRecheck catalogue={props.catalogue} />
        </Show>
      </Section>
    </Show>
  );
}

/**
 * The shared source file's own place: what the last check found, the saved
 * or chosen file, choosing one when none is saved, and the upload under
 * way. Its commands are the screen's own
 * ({@link CatalogueLoadSourceCommand}).
 */
export function CatalogueLoadSourceView(props: {
  catalogue: CatalogueLoadSourceProps;
}): JSX.Element {
  const source = () => props.catalogue.source;
  const sourceName = () => props.catalogue.copy.sourceName;
  return (
    <Section purpose="chapter" testId="puzzle-source-place">
      <SourceFiles source={source()} sourceName={sourceName()} />
      <SourceCheck catalogue={props.catalogue} />
      <Show when={source().status !== 'checking'}>
        <Show when={source().status === 'saved'}>
          <SourceReady catalogue={props.catalogue} />
        </Show>
        <Alerts scope="page" lifetime="event">
          <Show when={source().saveError} keyed>
            {(error) => (
              <Alert
                severity="error"
                dataSet={{ testid: 'puzzle-source-save-error' }}
              >
                {error}
              </Alert>
            )}
          </Show>
        </Alerts>
        <Show when={choosingFile(source())}>
          <SourceChoice catalogue={props.catalogue} />
        </Show>
        <Show when={source().upload}>
          {(upload) => (
            <SourceUpload upload={upload()} sourceName={sourceName()} />
          )}
        </Show>
      </Show>
    </Section>
  );
}
