import { describe, expect, mock, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EmptyState } from '@pkgs/ui-root-client-ts/empty-state';
import { ErrorState } from '@pkgs/ui-root-client-ts/error-state';
import { FormActionsFooter } from '@pkgs/ui-root-client-ts/form-actions-footer';
import { fireEvent, screen } from '@solidjs/testing-library';
import { mustQuery, renderUi } from './render';

const COMPACT = { width: 390, height: 800 };
const WIDE = { width: 1280, height: 900 };

describe('EmptyState', () => {
  test('always says what to do next, and the action is the primary', () => {
    const onClick = mock();
    renderUi(() => (
      <EmptyState
        variant="compact"
        title="No friends yet"
        body="Search for someone by username to add them."
        action={{ label: 'Find people', onClick }}
      />
    ));
    expect(
      screen.getByText('Search for someone by username to add them.')
    ).toHaveClass('textCaption');
    const action = screen.getByRole('button', { name: 'Find people' });
    expect(action).toHaveAttribute('data-intent', 'primary');
    fireEvent.click(action);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  test('a secondary way out sits beside the primary, outlined and neutral', () => {
    const onBack = mock();
    renderUi(() => (
      <EmptyState
        title="There's nothing at this address"
        body="The link may be old or mistyped."
        action={{ label: 'Go to Spaces', onClick: () => undefined }}
        secondaryAction={{ label: 'Go back', onClick: onBack }}
        dataSet={{ testid: 'not-found' }}
      />
    ));
    const back = screen.getByRole('button', { name: 'Go back' });
    expect(back).toHaveAttribute('data-intent', 'neutral');
    expect(back).toHaveAttribute('data-variant', 'outline');
    expect(back).toHaveAttribute('data-testid', 'not-found-secondary');
    fireEvent.click(back);
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  test('artwork in StateBlockIcon reserves explicit box dimensions to avoid layout shifts', () => {
    const css = readFileSync(
      resolve(
        import.meta.dirname,
        '../../ui-root-client-ts/src/state-block/state-block.module.css'
      ),
      'utf8'
    );
    const open = css.indexOf(
      '{',
      css.indexOf('.icon > [data-icon-family="artwork"]')
    );
    const rule = css
      .slice(open + 1, css.indexOf('}', open))
      .replace(/\s+/g, ' ');
    expect(rule).toContain('width: 100%;');
    expect(rule).toContain('height: 100%;');
    expect(rule).toContain('object-fit: contain;');
    expect(rule).not.toContain('width: auto');
    expect(rule).not.toContain('height: auto');
  });
});

describe('ErrorState', () => {
  test('renders what broke, what to do, and a retry with the default label', () => {
    const retry = mock();
    renderUi(() => (
      <ErrorState
        title="Couldn't load your spaces"
        body="Check your connection and try again."
        retry={{ onClick: retry }}
      />
    ));
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent("Couldn't load your spaces");
    expect(alert).toHaveTextContent('Check your connection and try again.');
    const button = screen.getByRole('button', { name: 'Retry' });
    expect(button).toHaveAttribute('data-intent', 'primary');
    fireEvent.click(button);
    expect(retry).toHaveBeenCalledTimes(1);
  });

  test('every variant shows the guidance line', () => {
    for (const variant of ['fill', 'compact', 'band'] as const) {
      const view = renderUi(() => (
        <ErrorState
          variant={variant}
          title="Friend request not sent"
          body="Try again later."
          secondary={{ label: 'Back', onClick: () => {} }}
        />
      ));
      expect(screen.getByRole('alert')).toHaveTextContent('Try again later.');
      view.unmount();
    }
  });
});

describe('FormActionsFooter', () => {
  const footer = () => (
    <FormActionsFooter
      cancel={{ label: 'Cancel', onClick: () => undefined }}
      submit={{ label: 'Save', operation: () => Promise.resolve() }}
    />
  );

  test('on phones the primary action comes first, full width, Cancel under it', () => {
    renderUi(footer, COMPACT);
    const root = mustQuery('[data-component="FormActionsFooter"]');
    expect(root).toHaveAttribute('data-layout', 'stacked');
    expect(root.className).toMatch(/\bflex-col\b/);
    const [first, second] = screen.getAllByRole('button');
    expect(first).toHaveAccessibleName('Save');
    expect(first?.className).toMatch(/\bw-full\b/);
    expect(second).toHaveAccessibleName('Cancel');
    expect(second?.className).toMatch(/\bw-full\b/);
  });

  test('on wide layouts both share one row, the primary on the right', () => {
    renderUi(footer, WIDE);
    const root = mustQuery('[data-component="FormActionsFooter"]');
    expect(root).toHaveAttribute('data-layout', 'row');
    expect(root.className).toMatch(/\bflex-row-reverse\b/);
    const [first] = screen.getAllByRole('button');
    expect(first).toHaveAccessibleName('Save');
    expect(first?.className).toMatch(/\bflex-1\b/);
  });
});
