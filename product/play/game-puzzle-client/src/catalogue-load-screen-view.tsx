import { Trans } from '@platform/lingui-solid-client/macro';
import type { Ancestor } from '@platform/ui-semantic-client/semantic-page';
import { Page } from '@platform/ui-semantic-client/semantic-page';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Activity } from '@platform/ui-semantic-client/semantic-session';
import type { DenialView } from '@platform/ui-semantic-client/semantic-state';
import {
  Alert,
  Restriction,
} from '@platform/ui-semantic-client/semantic-state';
import { placeBehind } from '@product/turn-game-client/screen-places';
import type { JSX } from '@solidjs/web';
import {
  type Component,
  createSignal,
  dynamicComponent,
  Match,
  Show,
  Switch,
} from 'solid-js';
import type {
  CatalogueLoadCopy,
  CatalogueLoadJob,
} from './catalogue-load-client';
import { CatalogueLoadHubView } from './catalogue-load-hub-view';
import {
  CATALOGUE_LOAD_PLACES,
  type CatalogueLoadLink,
  type CatalogueLoadPlace,
  type CatalogueLoadStage,
} from './catalogue-load-places';
import { CatalogueLoadSourceView } from './catalogue-load-source-view';
import { CatalogueLoadStop } from './catalogue-load-stop';
import type {
  CatalogueLoadFrameView,
  CatalogueLoadStopKind,
  CatalogueSourceView,
} from './catalogue-load-view';

export type CatalogueLoadScreenViewProps = {
  readonly frame: CatalogueLoadFrameView;
  readonly copy: CatalogueLoadCopy;
  /** Where loading stands. */
  readonly stage: CatalogueLoadStage;
  /** The small screen this device shows within the stage. */
  readonly place: CatalogueLoadPlace;
  readonly onOpen: (place: CatalogueLoadPlace) => void;
  /** The device's line to the load's status. */
  readonly link: CatalogueLoadLink;
  /** Why the person may not load, in the `denied` stage. */
  readonly denial?: DenialView | undefined;
  /** The puzzles available to solvers; `null` until a load reported it. */
  readonly pool: number | null;
  /** The latest load; `null` when none has run or is known. */
  readonly job: CatalogueLoadJob | null;
  readonly source: CatalogueSourceView;
  readonly onSelectFile: (file: File | null) => void;
  readonly onSave: () => Promise<void>;
  readonly onRecheck: () => void;
  readonly onStart: () => Promise<void>;
  readonly onStop: () => Promise<void>;
};

function placeTitle(
  props: CatalogueLoadScreenViewProps,
  Title: Component
): JSX.Element {
  return props.place.screen === 'source' ? props.copy.sourceName : <Title />;
}

function routedTrail(
  props: CatalogueLoadScreenViewProps,
  frame: Extract<CatalogueLoadFrameView, { kind: 'routed' }>,
  Title: Component
): readonly Ancestor[] {
  const title = <Title />;
  const behind = placeBehind(CATALOGUE_LOAD_PLACES, props.stage, props.place);
  return behind === null
    ? [frame.parent, { name: title }]
    : [
        frame.parent,
        { name: title, onClick: frame.onBack },
        { name: placeTitle(props, Title) },
      ];
}

function CatalogueLoadFrame(props: {
  readonly attempt: CatalogueLoadScreenViewProps;
  readonly children: JSX.Element;
}): JSX.Element {
  const routed = () =>
    props.attempt.frame.kind === 'routed' ? props.attempt.frame : null;
  const Title = dynamicComponent(() => props.attempt.copy.title);
  const Subtitle = dynamicComponent(() => props.attempt.copy.subtitle);
  return (
    <Show
      when={routed()}
      fallback={
        <Activity
          purpose="task"
          route="puzzles-import"
          title={placeTitle(props.attempt, Title)}
          description={
            props.attempt.place.screen === 'load' ? <Subtitle /> : undefined
          }
        >
          {props.children}
        </Activity>
      }
    >
      {(frame) => (
        <Page
          purpose="editor"
          route="puzzles-import"
          trail={routedTrail(props.attempt, frame(), Title)}
        >
          {props.children}
        </Page>
      )}
    </Show>
  );
}

function CatalogueConnection(props: {
  readonly catalogue: Pick<
    CatalogueLoadScreenViewProps,
    'link' | 'stage' | 'copy'
  >;
}): JSX.Element {
  return (
    <Show
      when={
        props.catalogue.link === 'offline' && props.catalogue.stage !== 'denied'
      }
    >
      <Alert severity="neutral" dataSet={{ testid: 'puzzle-load-offline' }}>
        <Trans>
          Showing the last saved status. Connect to check or save the{' '}
          {props.catalogue.copy.sourceName}, start loading, or stop loading.
        </Trans>
      </Alert>
    </Show>
  );
}

function CatalogueLoadContent(
  props: { readonly catalogue: CatalogueLoadScreenViewProps } & {
    readonly onAsk: (kind: CatalogueLoadStopKind) => void;
  }
): JSX.Element {
  return (
    <Section
      purpose="chapter"
      dataSet={{
        stage: props.catalogue.stage,
        place: props.catalogue.place.screen,
      }}
      testId="puzzle-load-content"
    >
      <CatalogueConnection catalogue={props.catalogue} />
      <Switch>
        <Match when={props.catalogue.place.screen === 'status'}>
          <Show when={props.catalogue.denial}>
            {(denial) => <Restriction denial={denial()} />}
          </Show>
        </Match>
        <Match when={props.catalogue.place.screen === 'load'}>
          <CatalogueLoadHubView
            copy={props.catalogue.copy}
            stage={props.catalogue.stage}
            link={props.catalogue.link}
            pool={props.catalogue.pool}
            job={props.catalogue.job}
            source={props.catalogue.source}
            onOpenSource={() => props.catalogue.onOpen({ screen: 'source' })}
            onRecheck={props.catalogue.onRecheck}
            onStart={props.catalogue.onStart}
            onAskStop={() => props.onAsk('loading')}
          />
        </Match>
        <Match when={props.catalogue.place.screen === 'source'}>
          <CatalogueLoadSourceView
            copy={props.catalogue.copy}
            link={props.catalogue.link}
            source={props.catalogue.source}
            onSelectFile={props.catalogue.onSelectFile}
            onSave={props.catalogue.onSave}
            onRecheck={props.catalogue.onRecheck}
            onAskStop={() => props.onAsk('saving')}
            onDone={() => props.catalogue.onOpen({ screen: 'load' })}
          />
        </Match>
      </Switch>
    </Section>
  );
}

/**
 * Loading a game's puzzle catalogue from a shared source file,
 * presentational. One shell (the connection notice and the confirmed stop)
 * around the place the stage shows: `status` says why the person may not
 * load, `load` is the hub (the pool, the source row, start or stop, and the
 * latest load) and `source` is where the shared file is checked, chosen,
 * uploaded and its upload stopped. `CatalogueLoadScreen` derives the stage
 * from the game's facts and keeps the place.
 */
export function CatalogueLoadScreenView(
  props: CatalogueLoadScreenViewProps
): JSX.Element {
  const [asked, setAsked] = createSignal<CatalogueLoadStopKind | null>(null);
  return (
    <CatalogueLoadFrame attempt={props}>
      <CatalogueLoadContent
        catalogue={props}
        onAsk={(kind) => setAsked(kind)}
      />
      <CatalogueLoadStop
        asked={asked()}
        onClose={() => setAsked(null)}
        uploading={props.stage === 'saving'}
        online={props.link !== 'offline'}
        jobStatus={props.job?.status ?? null}
        sourceName={props.copy.sourceName}
        onStop={props.onStop}
      />
    </CatalogueLoadFrame>
  );
}
