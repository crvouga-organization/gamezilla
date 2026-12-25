import { expect, test } from 'bun:test';
import { labelInName, visibleText } from '@platform/a11y-shared/name-rules';
import { byId, page } from './dom';

function button(body: string, name = 'Saving') {
  return byId(
    page(`<button id="target" aria-label="${name}">${body}</button>`),
    'target'
  );
}

test('invisible loading faces and visually clipped instructions are not part of the painted label', () => {
  for (const style of [
    'opacity:0',
    'position:absolute;clip:rect(0px, 0px, 0px, 0px)',
    'position:fixed;clip:rect(0px, 0px, 0px, 0px)',
    'clip-path:inset(50%)',
  ]) {
    const target = button(
      `<span style="${style}"><span>Save</span></span>Saving`
    );
    expect(visibleText(target)).toBe('Saving');
    expect(labelInName.applicable(target)).toBe(true);
    expect(labelInName.passes(target)).toBe(true);
  }
});

test('hiding a painted word from assistive technology cannot sidestep label in name', () => {
  for (const style of [
    'opacity:0.1',
    'position:absolute',
    'clip:rect(0px, 0px, 0px, 0px)',
    'clip-path:inset(10%)',
    'position:absolute;clip:rect(0px, 40px, 30px, 0px)',
  ]) {
    const target = button(
      `<span aria-hidden="true" style="${style}">Stop </span>Saving`
    );
    expect(labelInName.applicable(target)).toBe(true);
    expect(labelInName.passes(target)).toBe(false);
  }
  const unread = '<span aria-hidden="true">3</span> Notifications';
  expect(labelInName.passes(button(unread, 'Notifications'))).toBe(false);
  expect(labelInName.passes(button(unread, '3 Notifications'))).toBe(true);
});

test('a transparent control has no painted label until it becomes visible', () => {
  const target = byId(
    page(
      '<div style="opacity:0"><button id="target" aria-label="Send">Post</button></div>'
    ),
    'target'
  );
  expect(labelInName.applicable(target)).toBe(false);
  target.parentElement?.removeAttribute('style');
  expect(labelInName.applicable(target)).toBe(true);
  expect(labelInName.passes(target)).toBe(false);
});

test('display contents cannot hide descendants by applying effects to a missing box', () => {
  for (const effect of [
    'opacity:0',
    'clip-path:inset(50%)',
    'position:absolute;clip:rect(0px, 0px, 0px, 0px)',
  ]) {
    const target = button(
      `<span style="display:contents;${effect}" aria-hidden="true">Stop </span>Saving`
    );
    expect(labelInName.passes(target)).toBe(false);
  }
});

test('each expanded tree item owns its visible row, including text outside its child items', () => {
  const tree = page(
    '<div role="tree"><div id="parent" role="treeitem" aria-label="Books" aria-expanded="true">Books<div role="group"><div id="child" role="treeitem" aria-label="Tools">Novels</div></div></div></div>'
  );
  const parent = byId(tree, 'parent');
  const child = byId(tree, 'child');
  expect(labelInName.passes(parent)).toBe(true);
  expect(labelInName.applicable(child)).toBe(true);
  expect(labelInName.passes(child)).toBe(false);
  child.setAttribute('aria-label', 'Novels');
  expect(labelInName.passes(child)).toBe(true);
  child.setAttribute('aria-hidden', 'true');
  expect(labelInName.passes(parent)).toBe(false);
  child.removeAttribute('aria-hidden');
  child.insertAdjacentHTML('beforebegin', '<span aria-hidden="true"> 4</span>');
  expect(labelInName.passes(parent)).toBe(false);
});

test('decorative SVG artwork is distinct from labels and status text', () => {
  const mark =
    '<svg role="img" aria-hidden="true"><svg><rect width="5" height="5"/><text>C</text><text>3</text></svg><svg><rect width="5" height="5"/><text>A</text><text>1</text></svg></svg>';
  expect(labelInName.passes(button(mark + 'Saving'))).toBe(true);
  for (const visible of [
    '<svg role="img" aria-hidden="true"><rect width="5" height="5"/><text>CAT</text></svg>',
    '<svg aria-hidden="true"><text>Stop </text></svg>',
    '<svg role="img"><text>Stop </text></svg>',
    '<svg role="img" aria-hidden="true"><text>Stop </text></svg>',
    '<svg role="img" aria-hidden="true"><circle r="12"/><text>24</text></svg>',
    '<svg role="img" aria-hidden="true"><rect width="10" height="10"/><text tabindex="0">Pay</text></svg>',
    '<span role="img" aria-hidden="true">4</span>',
    '<span aria-hidden="true">Stop </span>',
  ]) {
    expect(labelInName.passes(button(visible + 'Saving'))).toBe(false);
  }
});

test('a painted command stays part of the label even with a decorative SVG background', () => {
  const action =
    '<svg role="img" aria-hidden="true"><rect width="64" height="20"/><text>Stop </text></svg>';
  expect(labelInName.passes(button(action + 'Saving'))).toBe(false);
  expect(labelInName.passes(button(action + 'Saving', 'Stop Saving'))).toBe(
    true
  );
});
