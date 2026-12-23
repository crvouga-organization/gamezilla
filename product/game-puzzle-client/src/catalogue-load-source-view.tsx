import { SourceMaterial } from '@platform/game-board-ui-client/composition';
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
import type { JSX } from '@solidjs/web';
import { dynamicComponent, Show } from 'solid-js';
import type {
  CatalogueLoadCopy,
  CatalogueSourceUpload,
} from './catalogue-load-client';
import type { CatalogueLoadLink } from './catalogue-load-places';
import { useCatalogueFormat } from './catalogue-load-result-view';
import type { CatalogueSourceView } from './catalogue-load-view';

export type CatalogueLoadSourceViewProps = {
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
  onAskStop: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const format = useCatalogueFormat();
  const percent = () => Math.floor(props.upload.progress * 100);
  return (
    <>
      <Section purpose="feedback" testId="puzzle-source-saving">
        <Progress
          scope="job"
          state="active"
          name={t`Uploading ${props.sourceName}`}
          fraction={props.upload.progress}
          summary={
            <Trans>
              {format.count(percent())}% of the {props.sourceName} is uploaded
              so far. Keep this screen open until the upload finishes.
            </Trans>
          }
          dataSet={{ testid: 'puzzle-source-progress' }}
        />
      </Section>
      <Show when={props.upload.stoppable}>
        <Action
          scope="step"
          purpose="request-removal"
          label={t`Stop uploading`}
          run={() => props.onAskStop()}
          dataSet={{ testid: 'puzzle-load-stop' }}
        />
      </Show>
    </>
  );
}

function useSourceSave(props: CatalogueLoadSourceViewProps) {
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
  readonly catalogue: CatalogueLoadSourceViewProps;
}): JSX.Element {
  const FileLabel = dynamicComponent(() => props.catalogue.copy.fileLabel);
  const FileHint = dynamicComponent(() => props.catalogue.copy.fileHint);
  const save = useSourceSave(props.catalogue);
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
      <Action
        purpose="primary"
        scope="step"
        operation={save}
        dataSet={{ testid: 'puzzle-source-save' }}
      />
    </>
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
    CatalogueLoadSourceViewProps,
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
  readonly catalogue: Pick<
    CatalogueLoadSourceViewProps,
    'link' | 'copy' | 'onDone'
  >;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <>
      <Alert severity="neutral" dataSet={{ testid: 'puzzle-source-ready' }}>
        <Show
          when={props.catalogue.link === 'offline'}
          fallback={
            <Trans>
              The {props.catalogue.copy.sourceName} is saved. Choose Done to
              start loading its puzzles.
            </Trans>
          }
        >
          <Trans>
            The {props.catalogue.copy.sourceName} is saved. Loading its puzzles
            can start once you are back online.
          </Trans>
        </Show>
      </Alert>
      <Action
        scope="step"
        purpose={props.catalogue.link === 'offline' ? 'alternative' : 'primary'}
        label={t`Done`}
        run={() => props.catalogue.onDone()}
        dataSet={{ testid: 'puzzle-source-done' }}
      />
    </>
  );
}

function SourceRecheck(props: {
  readonly catalogue: Pick<CatalogueLoadSourceViewProps, 'link' | 'onRecheck'>;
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

/**
 * The shared source file's own place: what the last check found, the saved
 * or chosen file, choosing and uploading one when none is saved, checking
 * again, and the upload under way with its stop.
 */
export function CatalogueLoadSourceView(
  props: CatalogueLoadSourceViewProps
): JSX.Element {
  const status = () => props.source.status;
  const choosing = () => choosingFile(props.source);
  const recheckOffered = () =>
    status() === 'check-failed' || status() === 'saved' || choosing();
  return (
    <Section purpose="chapter" testId="puzzle-source-place">
      <SourceFiles source={props.source} sourceName={props.copy.sourceName} />
      <SourceCheck catalogue={props} />
      <Show when={status() !== 'checking'}>
        <Show when={status() === 'saved'}>
          <SourceReady catalogue={props} />
        </Show>
        <Alerts scope="page" lifetime="event">
          <Show when={props.source.saveError} keyed>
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
        <Show when={choosing()}>
          <SourceChoice catalogue={props} />
        </Show>
        <Show when={props.source.upload}>
          {(upload) => (
            <SourceUpload
              upload={upload()}
              sourceName={props.copy.sourceName}
              onAskStop={props.onAskStop}
            />
          )}
        </Show>
        <Show when={recheckOffered()}>
          <SourceRecheck catalogue={props} />
        </Show>
      </Show>
    </Section>
  );
}
