import { expect } from 'bun:test';
import type { ContentPublicationControlsViewProps } from '@libs/puzzle-publication-client-ts/content-publication-controls-view';
import type { ContentAuthorScreenViewProps } from '@libs/puzzle-workspace-client-ts/content-author-screen-view';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { Observation, SampleAction } from '@pkgs/ui-evidence-client-ts/testing';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { mergeProps } from '@solidjs/web';
import { authorView, publicationView } from './puzzle-fixture-views';

export const DESKTOP = { width: 1440, height: 900 } as const;
export const PHONE = { width: 390, height: 844 } as const;
const resolved = (): Promise<void> => Promise.resolve(undefined);

export function mount(
  ui: () => JSX.Element,
  size: { width: number; height: number } = DESKTOP
): void {
  const time = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="messages" viewport={size}>
        {ui()}
      </TaskContext>
    </ClockProvider>
  ));
}

export function publication(
  overrides: Partial<ContentPublicationControlsViewProps> = {}
): JSX.Element {
  const initialState: ContentPublicationControlsViewProps = {
    copyState: { kind: 'draft' },
    kind: 'puzzle',
    validation: 'unchecked',
    validationMessage: '',
    proven: false,
    pending: null,
    published: false,
    disabled: false,
    before: (next) => <SampleAction testId="playtest" next={next()} />,
    onValidate: resolved,
    onPublish: resolved,
    onViewPublication: () => undefined,
    onWithdraw: () => undefined,
  };
  const state = mergeProps(initialState, overrides);
  return publicationView(state);
}

export function states(): (string | null)[] {
  return [
    ...screen.getByTestId('content-publication-steps').querySelectorAll('li'),
  ].map((step) => step.getAttribute('data-state'));
}

export function lead(): HTMLElement {
  const track = screen.getByTestId('content-publication-steps');
  const solid = [
    ...document.querySelectorAll<HTMLElement>('[data-variant="solid"]'),
  ].filter((button) => !track.contains(button));
  expect(solid.length).toBe(1);
  const only = solid[0];
  if (only === undefined) throw new Error('no lead action');
  return only;
}

export function builder(
  overrides: Partial<ContentAuthorScreenViewProps> = {}
): JSX.Element {
  const initialState: ContentAuthorScreenViewProps = {
    status: 'ready',
    documentId: 'doc-1',
    kind: 'puzzle',
    body: {
      title: 'Two crates',
      description: 'Push both crates.',
      difficulty: 'Easy',
      definition: '',
    },
    save: { saving: false, dirty: false, error: null },
    conflicted: false,
    metadataDisabled: false,
    disabled: false,
    place: { screen: 'publish' },
    onOpen: () => undefined,
    standing: { kind: 'playtest' },
    publication: publication({
      before: (next) => <SampleAction testId="playtest" next={next()} />,
    }),
    get stage() {
      return <Observation testId="editor" />;
    },
    onChangeBody: () => undefined,
    onSaveAgain: () => undefined,
    onReturnToLibrary: () => undefined,
    onLeave: () => undefined,
  };
  const state = mergeProps(initialState, overrides);
  return authorView(state);
}
