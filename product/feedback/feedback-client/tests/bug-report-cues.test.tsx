import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { InteractionHost } from '@platform/ui-semantic-client/semantic-page';
import {
  FeedbackRecorder,
  type UiCue,
} from '@platform/ui-semantic-client/testing';
import { flush } from 'solid-js';
import { userEvent, within } from 'storybook/test';
import { sampleAnnotations } from '../src/bug-report-form.example';
import { renderBugReportSurface } from '../src/bug-report-surface';
import { createDevice } from './support';

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const dispose of cleanups.splice(0)) dispose();
});

async function feedback() {
  const cues: UiCue[] = [];
  const source = renderWithI18n(() => (
    <FeedbackRecorder record={(cue) => cues.push(cue)}>
      <InteractionHost scope="application">{null}</InteractionHost>
    </FeedbackRecorder>
  ));
  const device = createDevice();
  const host = document.createElement('div');
  document.body.append(host);
  const dispose = renderBugReportSurface(host, device.controller, device);
  cleanups.push(() => {
    dispose();
    device.controller.dispose();
    host.remove();
    source.unmount();
  });
  await device.controller.ready;
  await device.controller.open();
  await device.controller.settled();
  flush();
  const press = (el: HTMLElement) => {
    cues.length = 0;
    el.click();
    flush();
    return [...cues];
  };
  const app = within(document.body);
  return {
    app,
    controller: device.controller,
    cues,
    press,
    click: (id: string) => press(app.getByTestId(id)),
  };
}

test('feedback category changes, validation and screenshot actions use the document cue port', async () => {
  const { app, click, cues } = await feedback();
  expect(click('bug-report-category-ui')).toEqual(['choose']);
  expect(click('bug-report-category-ui')).toEqual(['choose']);
  click('bug-report-send');
  expect(cues).toEqual(['press-primary', 'validation-error']);
  expect(app.getByTestId('bug-report-description')).toBeInvalid();
  expect(click('bug-report-remove-screenshot')).toContain('press-destructive');
});

test('the send shortcut waits for composition to finish and gives the same feedback as Send', async () => {
  const { app, cues } = await feedback();
  const description = app.getByTestId('bug-report-description');
  description.focus();
  cues.length = 0;
  description.dispatchEvent(
    new KeyboardEvent('keydown', {
      key: 'Enter',
      ctrlKey: true,
      isComposing: true,
      bubbles: true,
    })
  );
  flush();
  expect(cues).toEqual([]);
  await userEvent.keyboard('{Control>}{Enter}{/Control}');
  expect(cues).toEqual(['press-primary', 'validation-error']);
});

test('markup choices announce changes once and undo and redo work by button and keyboard', async () => {
  const { app, click, cues } = await feedback();
  const ImageElement = globalThis.Image;
  globalThis.Image = class extends ImageElement {
    override set src(_url: string) {
      this.width = 400;
      this.height = 600;
      this.dispatchEvent(new Event('load'));
    }
  };
  cleanups.push(() => {
    globalThis.Image = ImageElement;
  });
  expect(click('bug-report-annotate-screenshot')).toContain('forward');
  expect(click('annotator-tool-rect')).toEqual(['choose']);
  expect(click('annotator-tool-rect')).toEqual([]);
  expect(click('annotator-ink-amber')).toEqual(['choose']);
  expect(click('annotator-ink-amber')).toEqual([]);
  expect(click('annotator-undo')).toEqual([]);
  const canvas = app.getByTestId('annotator-canvas');
  expect(canvas.getAttribute('data-ready')).toBe('true');
  canvas.focus();
  expect(document.activeElement).toBe(canvas);
  await userEvent.keyboard('{Enter}{ArrowRight}{ArrowDown}{Enter}');
  expect(app.getByTestId('annotator-undo')).toBeEnabled();
  expect(click('annotator-undo')).toEqual(['back']);
  expect(click('annotator-redo')).toEqual(['forward']);
  cues.length = 0;
  await userEvent.keyboard('{Control>}z{Shift>}z{/Shift}{/Control}');
  expect(cues).toEqual(['back', 'forward']);
  expect(click('annotator-clear')).toEqual(['press-destructive']);
  expect(click('annotator-cancel')).toContain('cancel');
});

test('pin selection and removal have distinct cues inside the picker and on the draft', async () => {
  const { app, click, controller, press } = await feedback();
  controller.startPicking();
  controller.commitAnnotations(sampleAnnotations);
  await controller.settled();
  flush();
  click('bug-report-pick-elements');
  const first = app.getByRole('button', { name: /#1 Start match/ });
  expect(press(first)).toEqual(['pick']);
  expect(press(first)).toEqual([]);
  expect(press(app.getByRole('button', { name: 'Remove pin 1' }))).toEqual([
    'press-destructive',
  ]);
  expect(click('element-picker-done')).toContain('confirm');
  await controller.settled();
  flush();
  expect(
    press(app.getByRole('button', { name: /Remove pinned element 1/ }))
  ).toContain('press-destructive');
});

test('picker actions distinguish a saved pin from a target that became unavailable', async () => {
  const { app, click, cues } = await feedback();
  const item = document.createElement('button');
  item.textContent = 'Launch game';
  item.getBoundingClientRect = () => new DOMRect(50, 60, 120, 44);
  document.body.append(item);
  cleanups.push(() => item.remove());
  expect(click('bug-report-pick-elements')).toContain('picker-open');
  expect(click('element-picker-move')).toEqual(['step-up']);
  expect(click('element-picker-move')).toEqual(['step-down']);
  const choose = async () => {
    const select = app.getByRole('combobox', { name: 'Choose an item to pin' });
    select.focus();
    flush();
    cues.length = 0;
    const option = app.getByRole('option', { name: /Launch game/ });
    await userEvent.selectOptions(select, option);
    expect(cues).toEqual(['picker-select']);
  };
  await choose();
  expect(click('element-picker-add')).toEqual(['pick']);
  expect(app.getByTestId('element-picker-note')).toHaveFocus();
  await choose();
  item.remove();
  expect(click('element-picker-add')).toEqual(['warning']);
  expect(click('element-picker-cancel')).toContain('cancel');
});
