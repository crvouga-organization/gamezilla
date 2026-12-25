import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import type {
  CatalogueLoadCopy,
  CatalogueLoadJob,
} from '@product/game-puzzle-client/catalogue-load-client';
import {
  CatalogueLoadScreenView,
  type CatalogueLoadScreenViewProps,
} from '@product/game-puzzle-client/catalogue-load-screen-view';
import type { CatalogueSourceView } from '@product/game-puzzle-client/catalogue-load-view';
import type { JSX } from '@solidjs/web';
import { mergeProps } from '@solidjs/web';

const COPY: CatalogueLoadCopy = {
  title: () => 'Load chess puzzles',
  subtitle: () => 'Upload a missing Lichess file, then load its puzzles.',
  sourceName: 'Lichess file',
  fileLabel: () => 'Lichess puzzle database',
  fileAccept: '.csv',
  fileHint: () => 'Choose a .csv or .csv.zst file.',
};

export const SAVED: CatalogueSourceView = {
  status: 'saved',
  filename: 'lichess.csv',
  chosen: null,
  checkError: null,
  saveError: null,
  upload: null,
};
export const MISSING: CatalogueSourceView = {
  ...SAVED,
  status: 'missing',
  filename: null,
};
export const CHOSEN: CatalogueSourceView = {
  ...MISSING,
  status: 'chosen',
  chosen: 'alice-lichess.csv',
};
export const UPLOADING: CatalogueSourceView = {
  ...CHOSEN,
  status: 'uploading',
  upload: { progress: 0.5, sentBytes: 50, totalBytes: 100, stoppable: true },
};

export const JOB: CatalogueLoadJob = {
  status: 'adding',
  source: 'lichess.csv',
  progress: 0.25,
  processed: 5,
  added: 3,
  updated: 0,
  broken: 2,
  duplicates: 0,
  error: null,
  updatedAt: '2023-11-14T22:10:00.000Z',
  finishedAt: null,
};

const BASE: CatalogueLoadScreenViewProps = {
  frame: { kind: 'embedded' },
  copy: COPY,
  stage: 'ready',
  place: { screen: 'load' },
  onOpen: () => undefined,
  link: 'live',
  pool: 7,
  job: null,
  source: SAVED,
  onSelectFile: () => undefined,
  onSave: async () => undefined,
  onRecheck: () => undefined,
  onStart: async () => undefined,
  onStop: async () => undefined,
};

function mount(ui: () => JSX.Element): void {
  const time = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="conversation" viewport={{ width: 390, height: 844 }}>
        {ui()}
      </TaskContext>
    </ClockProvider>
  ));
}

export function loader(
  props: Partial<CatalogueLoadScreenViewProps> = {}
): void {
  const state = mergeProps(BASE, props);
  mount(() => (
    <CatalogueLoadScreenView
      frame={state.frame}
      copy={state.copy}
      stage={state.stage}
      place={state.place}
      onOpen={state.onOpen}
      link={state.link}
      denial={state.denial}
      pool={state.pool}
      job={state.job}
      source={state.source}
      onSelectFile={state.onSelectFile}
      onSave={state.onSave}
      onRecheck={state.onRecheck}
      onStart={state.onStart}
      onStop={state.onStop}
    />
  ));
}
