import { expect, test } from 'bun:test';
import { render, screen } from '@solidjs/testing-library';
import { BattleshipRegionOverview } from '../src/battleship-target-layout';

// regression: battleship-region-description-unsupported-aria
test('region outcomes use a linked accessible description', () => {
  render(() => (
    <BattleshipRegionOverview
      label="Choose a region"
      region={0}
      regions={['A1–E2', 'F1–J2']}
      descriptions={['A1: miss, latest shot', 'No shots in this region']}
      onRegion={() => {}}
      testId="linked-outcomes"
      overview={<div />}
    />
  ));
  const region = screen.getByTestId('linked-outcomes-area-0');
  const descriptionId = region.getAttribute('aria-describedby');
  expect(descriptionId).toBeTruthy();
  expect(document.getElementById(descriptionId ?? '')?.textContent).toBe(
    'A1: miss, latest shot'
  );
  expect(
    screen.getByRole('button', { description: 'A1: miss, latest shot' })
  ).toBe(region);
});
