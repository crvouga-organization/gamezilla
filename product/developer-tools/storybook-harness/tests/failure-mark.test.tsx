import { expect, test } from 'bun:test';
import { FormActionsFooter } from '@platform/ui-client/form-actions-footer';
import { MutationModal } from '@platform/ui-client/mutation-modal';
import { SurfaceStackProvider } from '@platform/ui-client/surface-stack';
import {
  Action,
  useOperation,
} from '@platform/ui-semantic-client/semantic-action';
import { explained } from '@platform/ui-semantic-client/semantic-content';
import { fireEvent, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { renderUi } from './render';

const REASON = 'That name is taken';

type Failing = (props: { readonly fail: () => Promise<void> }) => JSX.Element;

const form: Failing = ({ fail }) => (
  <FormActionsFooter
    cancel={{ label: 'Cancel', onClick: () => undefined }}
    submit={{ label: 'Save', operation: fail }}
  />
);

const dialog: Failing = ({ fail }) => (
  <SurfaceStackProvider>
    <MutationModal
      visible
      onClose={() => undefined}
      title="Rename the space?"
      message="Everybody sees the new name."
      submitLabel="Save"
      operation={fail}
      successTitle="Renamed"
    />
  </SurfaceStackProvider>
);

function FailingAction(props: { readonly fail: () => Promise<void> }) {
  const operation = useOperation({
    operation: () => props.fail(),
    labels: { idle: 'Save', error: "Couldn't save" },
  });
  return <Action purpose="primary" operation={operation} />;
}

const button: Failing = ({ fail }) => <FailingAction fail={fail} />;

async function alertAfter(show: Failing, error: Error): Promise<HTMLElement> {
  renderUi(() => show({ fail: () => Promise.reject(error) }));
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  return screen.findByRole('alert');
}

const marked = (alert: HTMLElement): boolean =>
  alert.closest('[data-unexplained]') !== null;

test.each([
  { where: 'a form', show: form },
  { where: 'a dialog', show: dialog },
  { where: 'a button', show: button },
])(
  '$where marks a failure that tells no reason, and only that',
  async ({ show }) => {
    const alone = await alertAfter(show, new Error('UNIQUE constraint failed'));
    expect(alone.textContent).not.toContain('UNIQUE');
    expect(marked(alone)).toBe(true);
  }
);

test.each([
  { where: 'a form', show: form },
  { where: 'a dialog', show: dialog },
  { where: 'a button', show: button },
])(
  '$where shows the reason of an explained failure without the mark',
  async ({ show }) => {
    const told = await alertAfter(show, explained(REASON));
    expect(told.textContent).toContain(REASON);
    expect(marked(told)).toBe(false);
  }
);
