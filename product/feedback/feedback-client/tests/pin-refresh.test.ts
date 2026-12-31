import { expect, test } from 'bun:test';
import type { ScreenshotOptions } from '@product/feedback-shared/evidence';
import type { ScreenshotFile } from '@product/feedback-shared/screenshots';
import { flush } from 'solid-js';
import { within } from 'storybook/test';
import { sampleAnnotations } from '../src/bug-report-form.example';
import { renderBugReportSurface } from '../src/bug-report-surface';
import { chosen, createDevice, PNG, settle } from './support';

const edited = {
  contentType: 'image/jpeg',
  bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]),
};
const remaining = {
  contentType: 'image/png',
  bytes: new Uint8Array([...PNG, 1, 240]),
};

function capture(options?: ScreenshotOptions): Promise<ScreenshotFile> {
  const marks = options?.marks ?? [];
  return Promise.resolve({
    contentType: 'image/png',
    bytes: new Uint8Array([
      ...PNG,
      ...marks.flatMap((mark) => [Number(mark.label), mark.box.x]),
    ]),
  });
}

async function pinnedDraft() {
  const device = createDevice();
  device.capture = capture;
  const { controller } = device;
  await controller.open();
  await controller.settled();
  controller.startPicking();
  controller.commitAnnotations(sampleAnnotations);
  await controller.settled();
  return device;
}

async function addSecondary(
  device: ReturnType<typeof createDevice>,
  action: 'remove' | 'edit'
) {
  const { controller } = device;
  await controller.addFiles([chosen()]);
  const second = controller.state().screenshots[1];
  if (!second) throw new Error('Missing second screenshot');
  if (action === 'remove') controller.removeScreenshot(second.id);
  else {
    controller.startAnnotating(second.id);
    await controller.saveAnnotatedScreenshot(second.id, edited);
  }
  await controller.settled();
}

test.each(['remove', 'edit'] as const)(
  'the sent automatic screenshot tracks the remaining pin when I %s a second picture',
  async (action) => {
    const device = await pinnedDraft();
    const { controller, sent } = device;
    await addSecondary(device, action);
    controller.removeAnnotation(1);
    await controller.send();
    expect(sent[0]?.submission.annotations).toMatchObject([
      { index: 1, subject: { box: { x: 240 } } },
    ]);
    expect(sent[0]?.files.pictures).toEqual(
      action === 'remove' ? [remaining] : [remaining, edited]
    );
    controller.dispose();
  }
);

test('a pending Send pauses for review when the refresh fails and keeps the edited upload', async () => {
  const device = await pinnedDraft();
  const { controller, sent } = device;
  await addSecondary(device, 'edit');
  const pending = Promise.withResolvers<ScreenshotFile | null>();
  device.capture = () => pending.promise;
  controller.removeAnnotation(1);
  const sending = controller.send();
  await settle();
  expect(sent).toHaveLength(0);
  pending.resolve(null);
  await sending;
  expect(sent).toHaveLength(0);
  expect(controller.state()).toMatchObject({
    phase: 'draft',
    notice: 'screenshot-refresh-failed',
    screenshots: [{ annotated: true }],
  });
  await controller.send();
  expect(sent[0]?.files.pictures).toEqual([edited]);
  expect(sent[0]?.submission.annotations).toHaveLength(1);
  controller.dispose();
});

test('an unusable refresh stays out of the sent report after reopening the draft', async () => {
  const device = await pinnedDraft();
  device.capture = () =>
    Promise.resolve({ contentType: 'image/png', bytes: new Uint8Array() });
  device.controller.removeAnnotation(1);
  await device.controller.settled();
  expect(device.controller.state().notice).toBe('screenshot-refresh-failed');
  expect(await device.store.listKeys('pictures/')).toEqual([]);
  device.controller.dispose();

  const reopened = createDevice(device.store);
  await reopened.controller.open();
  await reopened.controller.send();
  expect(reopened.highlights).toHaveLength(0);
  expect(reopened.sent[0]?.files.pictures).toEqual([]);
  expect(reopened.sent[0]?.submission.annotations).toHaveLength(1);
  reopened.controller.dispose();
});

test('a failed refresh keeps markup open on a different picture and preserves the saved edit', async () => {
  const device = await pinnedDraft();
  const { controller, sent } = device;
  await controller.addFiles([chosen()]);
  const upload = controller.state().screenshots[1];
  if (!upload) throw new Error('Missing uploaded screenshot');
  const pending = Promise.withResolvers<null>();
  device.capture = () => pending.promise;
  controller.removeAnnotation(1);
  controller.startAnnotating(upload.id);
  pending.resolve(null);
  await controller.settled();
  expect(controller.state().annotatingId).toBe(upload.id);
  await controller.saveAnnotatedScreenshot(upload.id, edited);
  expect(controller.state().notice).toBe('screenshot-refresh-failed');
  await controller.send();
  expect(sent[0]?.files.pictures).toEqual([edited]);
  controller.dispose();
});

test('a failed refresh during markup returns to the draft with a warning and enables Snap and Send', async () => {
  const device = await pinnedDraft();
  const { controller, sent } = device;
  const host = document.createElement('div');
  document.body.append(host);
  const unmount = renderBugReportSurface(host, controller, device);
  const app = within(document.body);
  const ImageElement = globalThis.Image;
  globalThis.Image = class extends ImageElement {
    override set src(_url: string) {
      this.width = 400;
      this.height = 600;
      this.dispatchEvent(new Event('load'));
    }
  };
  try {
    const pending = Promise.withResolvers<null>();
    device.capture = () => pending.promise;
    flush();
    app.getByRole('button', { name: 'Remove pinned element 1' }).click();
    flush();
    expect(controller.state().capturing).toBe(true);
    app.getByTestId('bug-report-annotate-screenshot').click();
    flush();
    expect(app.getByTestId('screenshot-annotator')).toBeVisible();
    pending.resolve(null);
    await controller.settled();
    flush();
    expect(controller.state()).toMatchObject({
      open: true,
      phase: 'draft',
      annotatingId: null,
      screenshots: [],
    });
    expect(app.queryByTestId('screenshot-annotator')).toBeNull();
    expect(app.getByTestId('bug-report-send')).toBeEnabled();
    const warning = app.getByTestId('bug-report-notice');
    expect(warning).toHaveAttribute('data-tone', 'warning');
    expect(warning).toHaveTextContent(
      'Use Snap to take a new one or send without it.'
    );
    device.capture = capture;
    const snap = app.getByTestId('bug-report-capture-screen');
    expect(snap).toBeEnabled();
    snap.click();
    await controller.settled();
    expect(controller.state().notice).toBeNull();
    await controller.send();
    expect(sent[0]?.files.pictures).toEqual([remaining]);
  } finally {
    globalThis.Image = ImageElement;
    unmount();
    host.remove();
    controller.dispose();
  }
});

test('a superseded refresh cannot discard the latest automatic screenshot', async () => {
  const device = await pinnedDraft();
  const { controller, sent } = device;
  device.capture = () => new Promise(() => undefined);
  controller.removeAnnotation(1);
  device.capture = capture;
  controller.removeAnnotation(1);
  controller.describe('The layout shifts');
  await controller.send();
  expect(sent[0]?.files.pictures).toEqual([
    { contentType: 'image/png', bytes: PNG },
  ]);
  controller.dispose();
});
