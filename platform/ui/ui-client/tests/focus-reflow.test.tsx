import { afterEach, expect, spyOn, test } from 'bun:test';
import { ScrollView } from '@platform/ui-client/scroll-view';
import { SurfaceStackProvider } from '@platform/ui-client/surface-stack';
import { cleanup, fireEvent, render } from '@solidjs/testing-library';
import { recordResizeTargets } from './resize-targets';

afterEach(cleanup);

function setPort(port: HTMLElement, top: () => number, height: number) {
  port.style.overflowY = 'auto';
  port.getBoundingClientRect = () => new DOMRect(0, top(), 320, height);
  Object.defineProperties(port, {
    clientHeight: { configurable: true, value: height },
    clientWidth: { configurable: true, value: 320 },
    scrollHeight: { configurable: true, value: 800 },
  });
}

function mount() {
  const resize = recordResizeTargets();
  const view = render(() => (
    <>
      <button type="button">Outside</button>
      <SurfaceStackProvider>
        <ScrollView dataSet={{ testid: 'page' }}>
          <div data-testid="panel">
            <button type="button">Retry</button>
          </div>
        </ScrollView>
      </SurfaceStackProvider>
    </>
  ));
  const page = view.getByTestId('page');
  const panel = view.getByTestId('panel');
  const target = view.getByRole('button', { name: 'Retry' });
  const layout = { offset: 120, inset: 0 };
  setPort(page, () => 20, 240);
  const panelTop = () => 20 + layout.inset - page.scrollTop;
  target.getBoundingClientRect = () =>
    new DOMRect(30, panelTop() + layout.offset - panel.scrollTop, 120, 44);
  target.focus();
  return {
    page,
    panel,
    panelTop,
    target,
    layout,
    view,
    resize,
    reflow: () => resize.reportHeights(new Map([[panel, 480]])),
  };
}

test('a growing text block reveals the current action locally, with clearance for pinned controls', () => {
  const { page, target, layout, reflow, resize } = mount();
  const scroll = spyOn(window, 'scrollTo');
  try {
    page.style.scrollPaddingBottom = '32px';
    reflow();
    expect(page.scrollTop).toBe(0);
    layout.offset = 300;
    reflow();
    const box = target.getBoundingClientRect();
    expect(box.bottom).toBeLessThanOrEqual(228);
    expect(box.bottom).toBeGreaterThanOrEqual(220);
    const top = page.scrollTop;
    reflow();
    expect(page.scrollTop).toBe(top);
    expect(document.activeElement).toBe(target);
    expect(scroll).not.toHaveBeenCalled();
  } finally {
    scroll.mockRestore();
    resize.restore();
  }
});

test('nested scrollers move only as far as needed, from the control outwards', () => {
  const { page, panel, panelTop, layout, target, reflow, resize } = mount();
  try {
    setPort(panel, panelTop, 150);
    layout.inset = 180;
    layout.offset = 240;
    reflow();
    const box = target.getBoundingClientRect();
    expect(panel.scrollTop).toBeGreaterThanOrEqual(134);
    expect(panel.scrollTop).toBeLessThanOrEqual(142);
    expect(page.scrollTop).toBeGreaterThan(0);
    expect(box.bottom).toBeLessThanOrEqual(260);
    expect(box.top).toBeGreaterThanOrEqual(panelTop());
    expect(box.bottom).toBeLessThanOrEqual(panelTop() + 150);
  } finally {
    resize.restore();
  }
});

test('reading past the focused control opts out until it comes back into view', () => {
  const { page, target, layout, reflow, resize } = mount();
  try {
    reflow();
    fireEvent.wheel(page, { deltaY: 300 });
    page.scrollTop = 300;
    fireEvent.scroll(page);
    layout.offset = 180;
    reflow();
    expect(page.scrollTop).toBe(300);
    expect(document.activeElement).toBe(target);
    page.scrollTop = 80;
    fireEvent.scroll(page);
    layout.offset = 400;
    reflow();
    expect(target.getBoundingClientRect().bottom).toBeLessThanOrEqual(260);
  } finally {
    resize.restore();
  }
});

test('moving focus away or disposing a surface releases the active path', () => {
  const { page, target, layout, reflow, resize, view } = mount();
  try {
    expect(resize.targets()).toContain(target);
    const other = view.getByRole('button', { name: 'Outside' });
    other.focus();
    layout.offset = 400;
    reflow();
    expect(document.activeElement).toBe(other);
    expect(page.scrollTop).toBe(0);
    expect(resize.targets()).not.toContain(target);
    target.focus();
    view.unmount();
    expect(resize.targets()).not.toContain(target);
  } finally {
    resize.restore();
  }
});
