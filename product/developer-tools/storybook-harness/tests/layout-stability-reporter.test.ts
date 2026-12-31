import { expect, test } from 'bun:test';
import { LAYOUT_STABILITY_ANNOTATION } from '../storybook/layout-stability-annotation';
import LayoutStabilityReporter from '../storybook/layout-stability-reporter';

const story = { titlePath: () => ['Board', 'Opening'] };

test('a passing story without a layout measurement fails the run', async () => {
  const reporter = new LayoutStabilityReporter();
  reporter.onTestEnd(story, {
    status: 'passed',
    annotations: [{ type: 'other' }],
  });
  expect(await reporter.onEnd({ status: 'passed' })).toEqual({
    status: 'failed',
  });
});
test('measured successes and skipped stories preserve the runner verdict', async () => {
  const reporter = new LayoutStabilityReporter();
  reporter.onTestEnd(story, {
    status: 'passed',
    annotations: [{ type: LAYOUT_STABILITY_ANNOTATION }],
  });
  reporter.onTestEnd(story, { status: 'skipped', annotations: [] });
  expect(await reporter.onEnd({ status: 'passed' })).toEqual({
    status: 'passed',
  });
  expect(await reporter.onEnd({ status: 'interrupted' })).toEqual({
    status: 'interrupted',
  });
});
