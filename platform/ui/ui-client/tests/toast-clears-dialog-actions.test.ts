import { expect, test } from 'bun:test';
import { join } from 'node:path';

const src = join(import.meta.dir, '..', 'src');

test('an alert raised over a dialog drops to the bottom safe area, not up the dialog', async () => {
  const css = await Bun.file(
    join(src, 'toast-stack/toast-stack.module.css')
  ).text();
  const rule =
    /:global\(body\):has\(\[data-modal-placement\]\)\s+\.host\[data-placement="bottom"\]\s*\{([^}]*)\}/.exec(
      css
    );
  expect(rule?.[1]).toMatch(
    /--toast-lift:\s*calc\(var\(--toast-safe-bottom\)\s*\+\s*var\(--ui-space-4\)\)/
  );
  expect(rule?.[1]).not.toContain('--toast-chrome-lift');
});

test('a failure toast keeps its retry beside the message so it stays short', async () => {
  const toaster = await Bun.file(join(src, 'toaster/index.tsx')).text();
  expect(toaster).toContain('box flex-row flex-wrap items-center gap-2');
});

// regression: short-phone-alert-reserve-pushes-page-below-the-fold
test('on a short phone an alert that holds room in the page stays at the top', async () => {
  const css = await Bun.file(
    join(src, 'toast-stack/toast-stack.module.css')
  ).text();
  const stack = await Bun.file(join(src, 'toast-stack/index.tsx')).text();
  expect(stack).toContain(
    "data-holds-place={props.stackProps.reserve === true ? '' : undefined}"
  );
  const relocated =
    /(\.host\[data-placement="top"\][^{]*)\{\s*@media \(max-height: 440px\)\s*\{\s*top: auto;/.exec(
      css
    );
  expect(relocated?.[1]).toContain(':not(:has(> [data-holds-place]))');
});
