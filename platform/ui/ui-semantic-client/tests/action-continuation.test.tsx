import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { createSignal, flush, Show } from 'solid-js';
import {
  Action,
  useContinuation,
  useStepNavigation,
} from '../src/semantic-action';
import { TaskContext } from './task-context';

function exercise(reveal: boolean) {
  const [shown, show] = createSignal(true);
  const view = renderWithI18n(() => {
    const back = useContinuation(reveal ? { reveal: true } : undefined);
    return (
      <TaskContext scope="content" viewport={{ width: 320, height: 454 }}>
        <Action purpose="alternative" label="Return" run={back.resume} />
        <Action purpose="alternative" label="Other" run={() => undefined} />
        <Show when={shown()}>
          <Action
            purpose="primary"
            label="Practice"
            run={() => show(false)}
            continuation={back}
          />
        </Show>
      </TaskContext>
    );
  });
  const action = (name: string) => view.getByRole('button', { name });
  return { action, show, view };
}

test.each([true, false])(
  'a continuation only reveals a clipped action when requested (reveal %s)',
  (reveal) => {
    const { action, view } = exercise(reveal);
    const practice = action('Practice');
    const scroller = view.container;
    scroller.style.overflowY = 'auto';
    Object.defineProperty(scroller, 'clientHeight', { value: 200 });
    Object.defineProperty(scroller, 'scrollHeight', { value: 500 });
    scroller.getBoundingClientRect = () => new DOMRect(0, 0, 320, 200);
    const scrolls: ScrollToOptions[] = [];
    scroller.scrollTo = (options) => {
      if (typeof options === 'object') scrolls.push(options);
    };
    let top = 185;
    practice.getBoundingClientRect = () => new DOMRect(0, top, 200, 44);
    try {
      action('Return').click();
      flush();
      expect(document.activeElement).toBe(practice);
      expect(scrolls).toEqual(reveal ? [{ top: 29, behavior: 'instant' }] : []);
      top = 40;
      action('Return').click();
      flush();
      expect(scrolls.length).toBe(reveal ? 1 : 0);
    } finally {
      view.unmount();
    }
  }
);

test('a late return target yields to a player who has moved focus elsewhere', () => {
  const { action, show, view } = exercise(true);
  try {
    action('Practice').click();
    flush();
    const back = action('Return');
    back.focus();
    back.click();
    flush();
    action('Other').focus();
    show(true);
    flush();
    expect(document.activeElement).toBe(action('Other'));
    action('Other').blur();
    show(false);
    flush();
    show(true);
    flush();
    expect(document.activeElement).not.toBe(action('Practice'));
  } finally {
    view.unmount();
  }
});

test.each([false, true])(
  'a continuation goes to the newly selected action when two mounted actions exchange it (reveal %s)',
  (reveal) => {
    const [last, setLast] = createSignal(false);
    const view = renderWithI18n(() => {
      const active = useContinuation(reveal ? { reveal: true } : undefined);
      const change = (value: boolean) => {
        setLast(value);
        active.resume();
      };
      return (
        <TaskContext scope="content">
          <Action
            scope="item"
            purpose="support"
            label="Next"
            disabled={last()}
            continuation={last() ? undefined : active}
            run={() => change(true)}
          />
          <Action
            scope="item"
            purpose="alternative"
            label="Previous"
            disabled={!last()}
            continuation={last() ? active : undefined}
            run={() => change(false)}
          />
        </TaskContext>
      );
    });
    try {
      const next = view.getByRole('button', { name: 'Next' });
      const previous = view.getByRole('button', { name: 'Previous' });
      next.focus();
      next.click();
      flush();
      expect(next).toBeDisabled();
      expect(previous).toHaveFocus();
      previous.click();
      flush();
      expect(previous).toBeDisabled();
      expect(next).toHaveFocus();
    } finally {
      view.unmount();
    }
  }
);

test.each([2, 3])(
  'a %i-step review keeps focus on the active direction until its last step',
  (total) => {
    const [index, select] = createSignal(0);
    const view = renderWithI18n(() => {
      const steps = useStepNavigation(() => total);
      return (
        <TaskContext scope="content" viewport={{ width: 320, height: 454 }}>
          <Action
            purpose="alternative"
            task="previous"
            label="Previous"
            continuation={steps.previous}
            disabled={index() === 0}
            run={() => steps.goTo(index() - 1, select)}
          />
          <Action
            purpose="alternative"
            task="next"
            label="Next"
            continuation={steps.next}
            disabled={index() === total - 1}
            run={() => steps.goTo(index() + 1, select)}
          />
        </TaskContext>
      );
    });
    try {
      const next = view.getByRole('button', { name: 'Next' });
      const previous = view.getByRole('button', { name: 'Previous' });
      next.focus();
      for (let i = 1; i < total; i++) {
        next.click();
        flush();
        expect(index()).toBe(i);
        expect(document.activeElement).toBe(i === total - 1 ? previous : next);
      }
      for (let i = total - 2; i >= 0; i--) {
        previous.click();
        flush();
        expect(index()).toBe(i);
        expect(document.activeElement).toBe(i === 0 ? next : previous);
      }
    } finally {
      view.unmount();
    }
  }
);
