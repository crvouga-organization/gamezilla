import { expect, mock, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { flush } from 'solid-js';
import { userEvent } from 'storybook/test';
import { ScreenshotAnnotator } from '../src/evidence-studio';

function control<T extends HTMLElement = HTMLElement>(name: string) {
  return present(
    document.querySelector<T>(`[data-testid="annotator-${name}"]`),
    name
  );
}

function mountAnnotator() {
  const onSave = mock(() => undefined);
  const onCancel = mock(() => undefined);
  renderWithI18n(() => (
    <ThemeProvider>
      <ScreenshotAnnotator
        imageUrl="data:image/png;base64,iVBORw0KGgo="
        onSave={onSave}
        onCancel={onCancel}
      />
    </ThemeProvider>
  ));
  flush();
  const canvas = control<HTMLCanvasElement>('canvas');
  expect(canvas.dataset['ready']).toBe('true');
  canvas.width = 400;
  canvas.height = 600;
  return { canvas, onSave, onCancel };
}

async function chooseTool(name: string) {
  const tool = control(`tool-${name}`);
  tool.focus();
  await userEvent.keyboard('{Enter}');
  expect(tool.getAttribute('aria-pressed')).toBe('true');
  control('canvas').focus();
  expect(document.activeElement).toBe(control('canvas'));
}

test('the markup frame first appears at the loaded screenshot dimensions', () => {
  const BrowserImage = globalThis.Image;
  let pending: HTMLImageElement | undefined;
  globalThis.Image = class extends BrowserImage {
    override set src(_url: string) {
      pending = this;
    }
  };
  try {
    renderWithI18n(() => (
      <ThemeProvider>
        <ScreenshotAnnotator
          imageUrl="pending.png"
          onSave={() => undefined}
          onCancel={() => undefined}
        />
      </ThemeProvider>
    ));
    flush();
    const canvas = control<HTMLCanvasElement>('canvas');
    const frame = present(canvas.parentElement, 'markup frame');
    expect(frame.hidden).toBe(true);
    const image = present(pending, 'loading image');
    image.width = 360;
    image.height = 720;
    image.dispatchEvent(new Event('load'));
    flush();
    expect(frame.hidden).toBe(false);
    expect(frame.style.getPropertyValue('--canvas-width')).toBe('360px');
    expect(frame.style.getPropertyValue('--canvas-ratio')).toBe('0.5');
    expect([canvas.width, canvas.height]).toEqual([360, 720]);
  } finally {
    globalThis.Image = BrowserImage;
  }
});

test('the ink check follows selection independently of keyboard focus', async () => {
  const { canvas } = mountAnnotator();
  const red = control('ink-red');
  const amber = control('ink-amber');
  red.focus();
  await userEvent.tab();
  expect(document.activeElement).toBe(amber);
  expect(red.getAttribute('aria-pressed')).toBe('true');
  expect(red.querySelector('svg')).not.toBeNull();
  expect(amber.querySelector('svg')).toBeNull();
  await userEvent.keyboard('{Enter}');
  expect(document.activeElement).toBe(amber);
  canvas.focus();
  expect(document.activeElement).toBe(canvas);
  expect(red.getAttribute('aria-pressed')).toBe('false');
  expect(red.querySelector('svg')).toBeNull();
  expect(amber.getAttribute('aria-pressed')).toBe('true');
  expect(amber.querySelector('svg')).not.toBeNull();
});

test('blur uses two keyboard corners, cancels with Escape and shares undo and redo', async () => {
  const { canvas, onCancel, onSave } = mountAnnotator();
  await chooseTool('blur');
  expect(canvas.tabIndex).toBe(0);
  expect(control('instructions').textContent).toContain('Arrow keys');
  expect(control('instructions').textContent).toContain('Enter');
  await userEvent.keyboard('{Enter}{Shift>}{ArrowRight}{ArrowDown}{/Shift}');
  expect(control('save')).toBeDisabled();
  await userEvent.keyboard('{Control>}{Enter}{/Control}');
  expect(onSave).not.toHaveBeenCalled();
  await userEvent.keyboard('{Escape}');
  expect(onCancel).not.toHaveBeenCalled();
  expect(control('undo')).toBeDisabled();
  expect(control('save')).toBeEnabled();
  expect(control('status').textContent).toContain('canceled');
  await userEvent.keyboard('{Enter}{ArrowLeft}{Enter}');
  expect(control('undo')).toBeDisabled();
  await userEvent.keyboard('{ArrowUp}{Enter}');
  expect(control('status').textContent).toContain('Blur added');
  expect(control('undo')).toBeEnabled();
  await userEvent.keyboard('{Control>}z{/Control}');
  expect(control('undo')).toBeDisabled();
  expect(control('redo')).toBeEnabled();
  expect(control('status').textContent).toContain('Blur removed');
  expect(document.activeElement).toBe(canvas);
  await userEvent.keyboard('{Control>}{Shift>}z{/Shift}{/Control}');
  expect(control('undo')).toBeEnabled();
  expect(control('redo')).toBeDisabled();
  expect(control('status').textContent).toContain('Blur restored');
  await userEvent.keyboard('{Escape}');
  expect(onCancel).toHaveBeenCalledTimes(1);
});

test('the pending blur preview never exports and Undo removes it from the image', async () => {
  const { canvas, onSave } = mountAnnotator();
  const draw = mock((..._args: unknown[]) => undefined);
  const context = {
    canvas,
    clearRect: () => draw.mockClear(),
    drawImage: draw,
    save: () => undefined,
    restore: () => undefined,
  };
  Object.defineProperty(canvas, 'getContext', { value: () => context });
  const encode = mock((cb: BlobCallback) => cb(new Blob(['jpeg'])));
  canvas.toBlob = encode;
  await chooseTool('blur');
  await userEvent.keyboard('{Enter}{Shift>}{ArrowLeft}{ArrowUp}{/Shift}');
  expect(draw.mock.calls.at(-1)?.slice(-4)).toEqual([160, 240, 40, 60]);
  await userEvent.keyboard('{Control>}{Enter}{/Control}');
  expect(encode).not.toHaveBeenCalled();
  await userEvent.keyboard('{Enter}{Control>}z{/Control}');
  expect(draw).toHaveBeenCalledTimes(1);
  await userEvent.keyboard('{Control>}{Shift>}z{/Shift}{Enter}{/Control}');
  expect(draw.mock.calls.at(-1)?.slice(-4)).toEqual([160, 240, 40, 60]);
  expect(encode).toHaveBeenCalledTimes(1);
  expect(onSave).toHaveBeenCalledTimes(1);
});

test.each([
  ['rect', 'Box'],
  ['arrow', 'Arrow'],
])('place a keyboard %s with distinct endpoints', async (tool, label) => {
  const { canvas } = mountAnnotator();
  await userEvent.tab();
  await userEvent.tab();
  await userEvent.tab();
  expect(document.activeElement).toBe(canvas);
  await chooseTool(tool);
  await userEvent.keyboard('{Enter}{Enter}');
  expect(control('undo')).toBeDisabled();
  await userEvent.keyboard('{ArrowRight}{ArrowDown}{Enter}');
  expect(control('status').textContent).toContain(`${label} added`);
  expect(control('undo')).toBeEnabled();
  expect(document.activeElement).toBe(canvas);
});
