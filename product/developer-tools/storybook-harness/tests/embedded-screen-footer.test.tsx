import { afterEach, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { Button } from '@platform/ui-client/button';
import { EmbeddedScreen } from '@platform/ui-client/embedded-screen';
import { Activity } from '@platform/ui-semantic-client/semantic-session';
import { cleanup, screen } from '@solidjs/testing-library';
import { createSignal, flush, Show } from 'solid-js';
import { mustQuery, renderUi } from './render';

afterEach(cleanup);

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };

function frame() {
  const root = mustQuery('[data-screen="task"]');
  return {
    root,
    scroller: present(root.querySelector('.scroll'), 'the one scroller'),
    footer: root.querySelector('[data-component="ScreenFooter"]'),
  };
}

function follows(before: Element, after: Element): boolean {
  return (
    (before.compareDocumentPosition(after) &
      Node.DOCUMENT_POSITION_FOLLOWING) !==
    0
  );
}

test('phones keep a task command under the thumb, outside the scrolling content', () => {
  renderUi(
    () => (
      <EmbeddedScreen screenId="task" footer={<Button title="Start" />}>
        <p data-testid="content">Choices</p>
      </EmbeddedScreen>
    ),
    PHONE
  );
  const { root, scroller, footer } = frame();
  const command = screen.getByRole('button', { name: 'Start' });
  expect(root.querySelectorAll('.scroll')).toHaveLength(1);
  expect(scroller.contains(screen.getByTestId('content'))).toBe(true);
  expect(scroller.contains(command)).toBe(false);
  expect(footer?.contains(command)).toBe(true);
  expect(root.lastElementChild).toBe(footer);
  expect(footer?.classList.contains('safeBottom')).toBe(true);
});

test('wide layouts show a task command directly after the content', () => {
  renderUi(
    () => (
      <EmbeddedScreen screenId="task" footer={<Button title="Start" />}>
        <p data-testid="content">Choices</p>
      </EmbeddedScreen>
    ),
    DESKTOP
  );
  const { scroller, footer } = frame();
  const command = screen.getByRole('button', { name: 'Start' });
  expect(footer?.contains(command)).toBe(true);
  expect(scroller.contains(command)).toBe(true);
  expect(follows(screen.getByTestId('content'), command)).toBe(true);
  expect(footer?.parentElement?.lastElementChild).toBe(footer);
});

test.each([PHONE, DESKTOP])(
  'a command that comes and goes at %j leaves the content mounted and no empty strip',
  (size) => {
    const [ready, setReady] = createSignal(false);
    let commands = 0;
    const Command = () => {
      commands += 1;
      return <Button title="Start" />;
    };
    renderUi(
      () => (
        <EmbeddedScreen
          screenId="task"
          footer={
            <Show when={ready()}>
              <Command />
            </Show>
          }
        >
          <p data-testid="content">Choices</p>
        </EmbeddedScreen>
      ),
      size
    );
    const { scroller, footer } = frame();
    const content = screen.getByTestId('content');
    expect(footer).toBeNull();
    setReady(true);
    flush();
    expect(frame().footer).not.toBeNull();
    expect(frame().scroller).toBe(scroller);
    expect(screen.getByTestId('content')).toBe(content);
    expect(commands).toBe(1);
    setReady(false);
    flush();
    expect(frame().footer).toBeNull();
    expect(frame().scroller).toBe(scroller);
  }
);

test('a task hands its decision to the frame, and one without a decision has no footer', () => {
  renderUi(
    () => (
      <Activity
        purpose="task"
        route="task"
        title="Import"
        decision={<Button title="Start" />}
      >
        <p>Choices</p>
      </Activity>
    ),
    PHONE
  );
  expect(
    frame().footer?.contains(screen.getByRole('button', { name: 'Start' }))
  ).toBe(true);
  cleanup();
  renderUi(
    () => (
      <Activity purpose="task" route="task" title="Pick a side" decision={null}>
        <p>Choices</p>
      </Activity>
    ),
    PHONE
  );
  expect(frame().footer).toBeNull();
});
