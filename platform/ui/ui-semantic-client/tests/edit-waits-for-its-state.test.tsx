import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { Edit } from '@platform/ui-semantic-client/semantic-field';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { waitFor } from '@solidjs/testing-library';
import { type Accessor, createMemo, Loading } from 'solid-js';

const DERIVATIONS = 12;
const CLOCK = { now: () => 0 };
const TIMERS = {
  setTimeout: () => 0,
  clearTimeout: () => undefined,
  setInterval: () => 0,
  clearInterval: () => undefined,
};

const derived = (source: Accessor<boolean>): Accessor<boolean> =>
  Array.from({ length: DERIVATIONS }).reduce<Accessor<boolean>>(
    (before) => createMemo(() => before()),
    source
  );

function Editor(props: { readonly editable: boolean }) {
  return (
    <Edit
      subject="portrait"
      route="portrait"
      trail={[]}
      cancel={{
        label: props.editable ? 'Close' : 'Leave',
        run: () => undefined,
      }}
      save={{
        label: props.editable ? 'Save' : 'Explore',
        pending: 'Saving…',
        failure: 'Could not save',
        allowed: props.editable,
        run: () => Promise.resolve(),
      }}
    >
      Name
    </Edit>
  );
}

// regression: opening-an-editor-directly-crashed-its-form
test.each([
  { editable: true, actions: ['Save', 'Close'] },
  { editable: false, actions: ['Explore', 'Leave'] },
])(
  'an editor offers $actions once it is known whether people may save',
  async ({ editable, actions }) => {
    const answer = Promise.withResolvers<boolean>();
    const view = renderWithI18n(() => {
      const known = derived(createMemo(() => answer.promise));
      return (
        <ClockProvider clock={CLOCK} timers={TIMERS}>
          <TaskContext scope="messages">
            <Loading fallback="Wait">
              <Editor editable={known()} />
            </Loading>
          </TaskContext>
        </ClockProvider>
      );
    });
    expect(view.container.textContent).toBe('Wait');
    answer.resolve(editable);
    await waitFor(() =>
      expect(
        [...view.container.querySelectorAll('button')].map(
          (button) => button.textContent
        )
      ).toEqual(actions)
    );
  }
);
