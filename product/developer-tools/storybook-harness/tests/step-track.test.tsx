import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ProgressionList,
  StepTrack,
  type StepTrackStep,
} from '@platform/ui-client/step-track';
import { fireEvent } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { mustQuery, renderUi } from './render';

const NAMES = { done: 'Done', current: 'Next', upcoming: 'Locked' };

describe('StepTrack', () => {
  test('reads its steps in order: a check once done, a number until then', () => {
    renderUi(() => (
      <StepTrack
        label="Steps to publish"
        stateNames={NAMES}
        steps={[
          { key: 'a', label: 'Playtest', state: 'done' },
          { key: 'b', label: 'Validate', state: 'current' },
          { key: 'c', label: 'Publish', state: 'upcoming' },
        ]}
      />
    ));
    const list = mustQuery('[data-component="StepTrack"] ol');
    expect(list.getAttribute('aria-label')).toBe('Steps to publish');
    const steps = [...list.querySelectorAll('li')];
    expect(steps.map((step) => step.getAttribute('data-state'))).toEqual([
      'done',
      'current',
      'upcoming',
    ]);
    expect(steps.map((step) => step.getAttribute('aria-current'))).toEqual([
      null,
      'step',
      null,
    ]);
    expect(steps[0]?.querySelector('svg')).not.toBeNull();
    expect(steps.map((step) => step.textContent)).toEqual([
      'PlaytestDone',
      '2ValidateNext',
      '3PublishLocked',
    ]);
  });
});

describe('StepTrack', () => {
  test('a step keeps its action element as its state changes', () => {
    const action = <button type="button">Validate</button>;
    const [state, setState] = createSignal<StepTrackStep['state']>('current');
    renderUi(() => (
      <StepTrack
        label="Steps"
        stateNames={NAMES}
        steps={[{ key: 'v', label: 'Validate', state: state(), action }]}
      />
    ));
    const button = mustQuery('[data-component="StepTrack"] button');
    setState('done');
    flush();
    expect(mustQuery('[data-component="StepTrack"] button')).toBe(button);
    expect(
      mustQuery('[data-component="StepTrack"] li').getAttribute('data-state')
    ).toBe('done');
  });

  test('reads one step a row, at every width', () => {
    const css = readFileSync(
      join(
        import.meta.dirname,
        '../../../../platform/ui/ui-client/src/step-track/step-track.module.css'
      ),
      'utf8'
    );
    expect(css).not.toContain('@container');
    expect(css).toMatch(/\.step \{\s*display: grid;/);
  });
});

describe('ProgressionList', () => {
  test('connects done, current, and upcoming steps and handles clicks and read-only rows', () => {
    const chosen: string[] = [];
    renderUi(() => (
      <ProgressionList
        title="Guided lessons"
        summary="1 / 3"
        items={[
          {
            key: 'a',
            number: 1,
            title: 'Opening',
            description: 'Move one square.',
            state: 'done',
            onPress: () => chosen.push('a'),
          },
          {
            key: 'b',
            number: 2,
            title: 'Walls',
            description: 'Place a wall.',
            state: 'current',
            badge: 'Up next',
            onPress: () => chosen.push('b'),
          },
          {
            key: 'c',
            number: 3,
            title: 'Spectator row',
            state: 'upcoming',
          },
        ]}
      />
    ));
    const steps = [
      ...document.querySelectorAll('[data-component="ProgressionStep"]'),
    ];
    expect(steps.map((el) => el.getAttribute('data-state'))).toEqual([
      'done',
      'current',
      'upcoming',
    ]);
    expect(steps[1]?.getAttribute('aria-current')).toBe('step');
    expect(steps[2]?.tagName).toBe('DIV');
    if (steps[1] === undefined) throw new Error('expected active step');
    expect(steps[1]).toHaveAccessibleName('2 Walls Place a wall. Up next');
    expect(steps[0]).toHaveAccessibleName('Opening Move one square.');
    fireEvent.click(steps[1]);
    expect(chosen).toEqual(['b']);
  });
});
