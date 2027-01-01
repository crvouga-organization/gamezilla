import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { fireEvent } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { quoridorLesson } from '../src/quoridor-lesson';
import { routeTrial } from '../src/quoridor-trials';

function trialText(read: () => string | undefined) {
  const view = renderWithI18n(() => <>{read()}</>);
  const text = view.container.textContent;
  view.unmount();
  return text;
}

for (const mode of ['classic', 'four', 'hill'] as const) {
  test(mode + ' keeps the trial goal alongside a hint and after Undo', () => {
    const race = routeTrial(mode, 'race');
    const start = race.initial();
    const first = present(race.play(start, 'e2', 0), 'first round');
    const restored = present(race.play(first, 'undo', 1), 'undo first round');
    const goal = trialText(() => race.challenge?.());
    const prompt = (state: string, count: number) =>
      trialText(() => race.nextPrompt?.(state, count, true));
    expect(goal).toContain('Race as South');
    expect(prompt(start, 0)).toBe(goal);
    expect(prompt(first, 1)).toContain('Runners played');
    expect(prompt(restored, 2)).toBe(goal);
  });
}

for (const mode of ['classic', 'hill'] as const) {
  const hill = mode === 'hill';
  test(
    mode +
      ' adds jump practice after the existing course and helps recover a miss',
    () => {
      const course = quoridorLesson(hill);
      expect(course.map((step) => step.id)).toEqual([
        'advance-your-pawn',
        'block-a-crossing',
        'reach-your-goal',
        'jump-an-opponent',
        'diagonal-sidestep',
        'place-a-vertical-wall',
        'route-detour',
        'route-defense',
        'route-race',
        'route-finish',
        'route-parity',
        ...(hill ? [] : ['route-trap']),
        'route-jump',
      ]);
      const step = present(course.at(-1), 'jump practice');
      const start = step.initial();
      const miss = present(step.play(start, hill ? 'c3' : 'c7', 0), 'miss');
      expect(step.play(miss, 'undo', 1)).toBe(start);
      const setup = present(
        step.play(start, hill ? 'e3' : 'e7', 0),
        'straight approach'
      );
      const win = present(
        step.play(setup, hill ? 'e5' : 'e9', 1),
        'winning jump'
      );
      expect(step.reachedGoal?.(setup, 1)).toBe(false);
      expect(step.reachedGoal?.(win, 2)).toBe(true);
      const view = renderWithI18n(() => (
        <>
          {step.nextPrompt?.(miss, 1)}
          {step.mistakePrompt?.(hill ? 'd3' : 'd7', setup, 1)}
          {step.prompt()}
          {step.success()}
        </>
      ));
      const text = view.container.textContent;
      expect(text).toContain('No jump reaches the goal');
      expect(text).toContain('You can still win from here');
      expect(text).toContain('opens a diagonal jump');
      expect(text).toContain(
        hill ? 'jump straight over East' : 'jump straight over North'
      );
      view.unmount();
    }
  );
  test(mode + ' reports the winning reply and allows a fresh defense', () => {
    const step = routeTrial(mode, 'defense');
    const miss = hill ? 'e4' : 'd8';
    const initial = step.initial();
    expect(step.play(initial, miss, 0)).toBeNull();
    const view = renderWithI18n(() => (
      <>{step.mistakePrompt?.(miss, initial, 0)}</>
    ));
    expect(view.container.textContent).toContain(
      hill
        ? 'West gold diamond would win on e5'
        : 'North gold diamond would win on e1'
    );
    const actions = (hill ? 'd5v e4 e5' : 'e1h d8 d9').split(' ');
    const final = actions.reduce(
      (pos, action, index) =>
        present(step.play(pos, action, index), 'legal defense'),
      initial
    );
    expect(step.reachedGoal?.(final, actions.length)).toBe(true);
    view.unmount();
  });

  test(mode + ' identifies a costly wall', () => {
    const step = routeTrial(mode, 'detour');
    const view = renderWithI18n(() => (
      <>{step.mistakePrompt?.(hill ? 'd3h' : 'b2h', step.initial(), 0)}</>
    ));
    expect(view.container.textContent).toContain(
      hill ? '4 steps instead of 2' : '8 steps instead of 7'
    );
    view.unmount();
  });
}

test('race hint appears on request and clears on restart', async () => {
  const step = routeTrial('hill', 'race');
  const { clock, timers } = createHarnessClock();
  const [guide, setGuide] = createSignal(false);
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext>
        <step.Board
          position={step.initial()}
          moveCount={0}
          syncKey={0}
          complete={false}
          readOnly={false}
          showGuide={guide()}
          onAction={() => {}}
          onGuide={() => {}}
          onLeave={() => {}}
        />
      </TaskContext>
    </ClockProvider>
  ));
  await view.findByTestId('compare-routes');
  expect(view.container.textContent).not.toContain('Get to d4');
  expect(view.queryByTestId('trial-example')).toBeNull();
  setGuide(true);
  flush();
  expect(view.container.textContent).toContain('Get to d4');
  setGuide(false);
  flush();
  expect(view.container.textContent).not.toContain('Get to d4');
  view.unmount();
});

for (const mode of ['classic', 'hill'] as const) {
  test(
    mode + ' shows one move at a time and restores the live trial',
    async () => {
      const step = routeTrial(mode, 'race');
      const position = present(
        step.play(step.initial(), 'e2', 0),
        'first round'
      );
      const { clock, timers } = createHarnessClock();
      const submitted: string[] = [];
      const [sync, reset] = createSignal(0);
      const view = renderWithI18n(() => (
        <ClockProvider clock={clock} timers={timers}>
          <TaskContext>
            <step.Board
              position={position}
              moveCount={1}
              syncKey={sync()}
              complete={false}
              readOnly={false}
              showGuide
              onAction={(action) => submitted.push(action)}
              onGuide={() => {}}
              onLeave={() => {}}
            />
          </TaskContext>
        </ClockProvider>
      ));
      await view.findByTestId('undo-round');
      const click = (id: string) => {
        fireEvent.click(view.getByTestId(id));
        flush();
      };
      const note = () => view.getByTestId('trial-example-step').textContent;
      click('compare-routes');
      const distance = () => view.getByTestId('route-0').textContent;
      const original = distance();
      click('trial-example');
      expect(distance()).not.toBe(original);
      expect(view.queryByTestId('undo-round')).toBeNull();
      click('trial-next');
      expect(note()).toContain('moves to e2');
      click('trial-next');
      expect(note()).toContain(mode === 'hill' ? 'West' : 'North');
      click('trial-previous');
      expect(note()).toContain('moves to e2');
      for (let i = 1; i < (mode === 'hill' ? 17 : 15); i++) click('trial-next');
      expect(note()).toContain(mode === 'hill' ? 'wins on e5' : 'wins on e9');
      click('trial-return');
      expect(distance()).toBe(original);
      expect(view.queryByTestId('trial-next')).toBeNull();
      expect(view.getByTestId('undo-round')).toBeDefined();
      click('trial-example');
      reset(1);
      flush();
      expect(view.queryByTestId('trial-next')).toBeNull();
      expect(submitted).toEqual([]);
      click('undo-round');
      expect(submitted).toEqual(['undo']);
      view.unmount();
    }
  );
}
