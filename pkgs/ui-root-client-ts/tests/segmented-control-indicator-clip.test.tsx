import { afterEach, expect, test } from 'bun:test';
import { SegmentedControl } from '@pkgs/ui-root-client-ts/segmented-control';
import { cleanup, render } from '@solidjs/testing-library';

afterEach(cleanup);

// regression: battleship-switch-overshoot-zooms-board
test('the sliding indicator is clipped to the track so a spring overshoot cannot overflow what holds the control', () => {
  render(() => (
    <SegmentedControl
      segments={[
        { key: 'own', label: 'Own' },
        { key: 'target', label: 'Target' },
      ]}
      selected="target"
      onSelect={() => undefined}
      dataSet={{ testid: 'switch' }}
    />
  ));
  const track = document.querySelector<HTMLElement>(
    '[data-component="SegmentedControl"]'
  );
  const indicator = document.querySelector<HTMLElement>(
    '[data-component="SegmentIndicator"]'
  );
  expect(track).not.toBeNull();
  expect(indicator).not.toBeNull();
  const clip = indicator?.parentElement;
  expect(clip?.getAttribute('data-component')).toBe('SegmentIndicatorClip');
  expect(clip?.parentElement).toBe(track);
  expect(clip?.classList.contains('overflow-hidden')).toBe(true);
  expect(clip?.classList.contains('absolute')).toBe(true);
  expect(clip?.classList.contains('inset-0')).toBe(true);
});
