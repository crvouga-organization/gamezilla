import { expect, test } from 'bun:test';
import { ProgressBar } from '@pkgs/ui-root-client-ts/progress-bar';
import { fireEvent, screen } from '@solidjs/testing-library';
import { createSignal } from 'solid-js';
import { renderUi } from './render';

test('a labelled progress bar keeps its percentage and accessible value reactive', () => {
  const [progress, setProgress] = createSignal(0);
  renderUi(() => (
    <>
      <ProgressBar
        label="Uploading file"
        progress={progress()}
        description="Keep this screen open."
      />
      <button type="button" onClick={() => setProgress(0.45)}>
        Advance
      </button>
      <button type="button" onClick={() => setProgress(1)}>
        Finish
      </button>
    </>
  ));
  const bar = screen.getByRole('progressbar', { name: 'Uploading file' });
  expect(screen.getByText('0%')).toBeInTheDocument();
  fireEvent.click(screen.getByText('Advance'));
  expect(bar).toHaveAttribute('aria-valuenow', '0.45');
  expect(screen.getByText('45%')).toBeInTheDocument();
  fireEvent.click(screen.getByText('Finish'));
  expect(bar).toHaveAttribute('aria-valuenow', '1');
  expect(screen.getByText('100%')).toBeInTheDocument();
});

test('a nonnumeric progress input never exposes an invalid accessible value', () => {
  // regression: progress-bar-nan-value
  renderUi(() => <ProgressBar label="Uploading file" progress={Number.NaN} />);
  expect(
    screen.getByRole('progressbar', { name: 'Uploading file' })
  ).toHaveAttribute('aria-valuenow', '0');
  expect(screen.getByText('0%')).toBeInTheDocument();
});

test('progress clamps to the unit range and exposes its bounds', () => {
  renderUi(() => <ProgressBar progress={1.4} label="Upload" />);
  const bar = screen.getByRole('progressbar', { name: 'Upload' });
  expect(bar).toHaveAttribute('aria-valuenow', '1');
  expect(bar).toHaveAttribute('aria-valuemin', '0');
  expect(bar).toHaveAttribute('aria-valuemax', '1');
  expect(screen.getByText('100%')).toBeInTheDocument();
});

test('an unlabelled bar is the bare track, with no percentage or description', () => {
  renderUi(() => <ProgressBar progress={0.5} description="Hidden copy" />);
  expect(screen.getByRole('progressbar')).toHaveAttribute(
    'aria-valuenow',
    '0.5'
  );
  expect(screen.queryByText(/%/)).toBeNull();
  expect(screen.queryByText('Hidden copy')).toBeNull();
});

test('discrete segments render individual states', () => {
  renderUi(() => (
    <ProgressBar
      accessibleLabel="Pack progress"
      progress={0.5}
      segments={['done', 'done', 'current', 'open']}
    />
  ));
  const bar = screen.getByRole('progressbar', { name: 'Pack progress' });
  expect(bar).toHaveAttribute('aria-valuenow', '0.5');
  expect(
    [...bar.querySelectorAll('[data-state]')].map((el) =>
      el.getAttribute('data-state')
    )
  ).toEqual(['done', 'done', 'current', 'open']);
});

test('a 32-step pack keeps one segment per step', () => {
  const states = Array.from({ length: 32 }, (_, i) =>
    i < 30
      ? ('done' as const)
      : i === 30
        ? ('current' as const)
        : ('open' as const)
  );
  renderUi(() => (
    <ProgressBar
      accessibleLabel="Pack progress"
      progress={30 / 32}
      segments={states}
    />
  ));
  const bar = screen.getByRole('progressbar', { name: 'Pack progress' });
  expect(bar.querySelectorAll('[data-state]')).toHaveLength(32);
});

test('a very long sequence is condensed instead of dropping the track', () => {
  const states = Array.from({ length: 200 }, (_, i) =>
    i < 100
      ? ('done' as const)
      : i === 100
        ? ('current' as const)
        : ('open' as const)
  );
  renderUi(() => (
    <ProgressBar
      accessibleLabel="Pack progress"
      progress={0.5}
      segments={states}
    />
  ));
  const bar = screen.getByRole('progressbar', { name: 'Pack progress' });
  const got = [...bar.querySelectorAll('[data-state]')].map((el) =>
    el.getAttribute('data-state')
  );
  expect(got).toHaveLength(40);
  expect(got.filter((s) => s === 'current')).toHaveLength(1);
  expect(got[0]).toBe('done');
  expect(got[39]).toBe('open');
});
