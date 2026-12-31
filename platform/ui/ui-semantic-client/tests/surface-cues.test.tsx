import { expect, spyOn, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { createSignal, flush } from 'solid-js';
import { Refusal, Surface } from '../src/semantic-surface';
import { FeedbackRecorder, TaskContext } from './task-context';

test('a stepped dialog sounds only on entering and leaving the task with the current theme', () => {
  const [active, setActive] = createSignal(false);
  const [initial, setInitial] = createSignal(true);
  const [covered, setCovered] = createSignal(false);
  const [theme, setTheme] = createSignal('soft');
  const heard: string[] = [];
  const warn = spyOn(console, 'warn');
  const error = spyOn(console, 'error');
  try {
    const view = renderWithI18n(() => (
      <TaskContext viewport={{ width: 390, height: 800 }}>
        <FeedbackRecorder record={(cue) => heard.push(theme() + '/' + cue)}>
          <Surface
            purpose="decision"
            title="Sign in"
            visible={active() && !covered()}
            step={{ initial: initial(), active: active() }}
            onClose={() => setActive(false)}
          >
            Choose a method
          </Surface>
        </FeedbackRecorder>
      </TaskContext>
    ));
    try {
      flush();
      expect(heard).toEqual([]);
      setActive(true);
      flush();
      expect(heard).toEqual(['soft/modal-open']);
      setInitial(false);
      setTheme('bright');
      flush();
      setCovered(true);
      flush();
      expect(view.queryByRole('dialog')).toBeNull();
      setCovered(false);
      flush();
      expect(view.getByRole('dialog')).toBeDefined();
      expect(heard).toEqual(['soft/modal-open']);
      setActive(false);
      flush();
      expect(heard).toEqual(['soft/modal-open', 'bright/modal-close']);
    } finally {
      view.unmount();
    }
    const messages = [...warn.mock.calls, ...error.mock.calls]
      .flat()
      .map(String);
    expect(messages.filter((m) => m.includes('STRICT_READ_UNTRACKED'))).toEqual(
      []
    );
  } finally {
    warn.mockRestore();
    error.mockRestore();
  }
});

test('an initially open modal sounds once and a denial warns only upon entry', () => {
  const [visible, setVisible] = createSignal(true);
  const [denied, setDenied] = createSignal(false);
  const heard: string[] = [];
  const view = renderWithI18n(() => (
    <TaskContext viewport={{ width: 1200, height: 800 }}>
      <FeedbackRecorder record={(cue) => heard.push(cue)}>
        <Surface
          purpose={denied() ? 'denial' : 'decision'}
          title="Access"
          visible={visible()}
          onClose={() => setVisible(false)}
        >
          Access details
        </Surface>
      </FeedbackRecorder>
    </TaskContext>
  ));
  try {
    flush();
    expect(heard).toEqual(['modal-open']);
    setDenied(true);
    flush();
    setVisible(false);
    flush();
    expect(heard).toEqual(['modal-open']);
    setVisible(true);
    flush();
    expect(heard).toEqual(['modal-open', 'warning']);
    setDenied(false);
    flush();
    setVisible(false);
    flush();
    expect(heard).toEqual(['modal-open', 'warning', 'modal-close']);
  } finally {
    view.unmount();
  }
});

test('Refusal plays the warning cue when shown and renders artwork above its body', () => {
  const [visible, setVisible] = createSignal(false);
  const heard: string[] = [];
  const view = renderWithI18n(() => (
    <TaskContext viewport={{ width: 1200, height: 800 }}>
      <FeedbackRecorder record={(cue) => heard.push(cue)}>
        <Refusal
          visible={visible()}
          onDismiss={() => setVisible(false)}
          denial={{
            subject: 'quota',
            title: "You've reached today's limit",
            body: 'Come back tomorrow or upgrade to the offer.',
            dataSet: { testid: 'usage-limit-refusal' },
          }}
        />
      </FeedbackRecorder>
    </TaskContext>
  ));
  try {
    flush();
    expect(heard).toEqual([]);
    setVisible(true);
    flush();
    expect(heard).toEqual(['warning']);
    const dialog = view.getByTestId('usage-limit-refusal');
    expect(dialog.querySelector('svg, img')).not.toBeNull();
  } finally {
    view.unmount();
  }
});
