import { afterEach, expect, test } from 'bun:test';
import { ChipGroup } from '@platform/ui-client/chip-group';
import { SegmentedControl } from '@platform/ui-client/segmented-control';
import { cleanup, render, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

type Strength = 'easy' | 'hard';
type Choice = {
  readonly options: () => { key: Strength; label: string }[];
  readonly strength: () => Strength;
  readonly choose: (strength: Strength) => void;
};

const CONTROLS: readonly (readonly [string, (props: Choice) => JSX.Element])[] =
  [
    [
      'chips',
      (props) => (
        <ChipGroup
          inline
          aria-label="Difficulty"
          options={props.options()}
          selected={props.strength()}
          onSelect={props.choose}
        />
      ),
    ],
    [
      'segments',
      (props) => (
        <SegmentedControl
          aria-label="Difficulty"
          segments={props.options()}
          selected={props.strength()}
          onSelect={props.choose}
        />
      ),
    ],
  ];

// regression: chosen-answer-loses-keyboard-focus
test.each(CONTROLS)(
  'the chosen answer keeps the focus when its %s are described anew',
  (_name, control) => {
    const [strength, choose] = createSignal<Strength>('easy');
    const options = () => [
      { key: 'easy' as const, label: strength() === 'easy' ? 'Easy' : 'Mild' },
      { key: 'hard' as const, label: 'Hard' },
    ];
    render(() => control({ options, strength, choose }));
    const easy = screen.getByRole('radio', { name: 'Easy' });
    const hard = screen.getByRole('radio', { name: 'Hard' });
    hard.focus();
    hard.click();
    flush();
    expect(strength()).toBe('hard');
    expect(document.activeElement).toBe(hard);
    expect(screen.getAllByRole('radio')).toEqual([easy, hard]);
    expect(easy.textContent).toBe('Mild');
    expect(hard.getAttribute('aria-checked')).toBe('true');
  }
);
