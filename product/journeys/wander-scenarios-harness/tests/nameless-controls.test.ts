/// <reference lib="dom" />

import { afterEach, expect, test } from 'bun:test';
import { visibilityOf } from '@platform/ui-testing-shared/dom-inventory';
import { nameWhatHasNoName } from '../src/nameless-controls';

function page(html: string): void {
  document.body.innerHTML = html;
}

function read(): readonly (string | null)[] {
  nameWhatHasNoName(visibilityOf(document));
  return [...document.querySelectorAll('button, input, [role="switch"]')].map(
    (control) => control.getAttribute('data-testid')
  );
}

function changesOf(work: () => void): number {
  const observer = new MutationObserver(() => undefined);
  observer.observe(document.body, { subtree: true, attributes: true });
  work();
  const changes = observer.takeRecords().length;
  observer.disconnect();
  return changes;
}

function control(selector: string): Element {
  const found = document.querySelector(selector);
  if (found === null) throw new Error(`no ${selector} on this page`);
  return found;
}

afterEach(() => {
  document.body.replaceChildren();
});

test('a control without a name gets the one a person would say, and equal ones are numbered', () => {
  page(
    '<button>Save</button><button data-testid="undo">Undo</button><button>Save</button>'
  );
  expect(read()).toEqual(['button Save', 'undo', 'button Save (2)']);
});

test('reading an unchanged page again leaves it untouched', () => {
  page('<button>Save</button><button>Save</button><input aria-label="Name">');
  const names = read();
  expect(changesOf(() => expect(read()).toEqual(names))).toBe(0);
});

test('a name follows what the control says now', () => {
  page('<button>Save</button><button>Undo</button>');
  read();
  control('button').textContent = 'Saved';
  expect(read()).toEqual(['button Saved', 'button Undo']);
});

test('a control that nobody sees any more loses its name to the next one', () => {
  page('<button hidden>Save</button><button>Save</button>');
  expect(read()).toEqual([null, 'button Save']);
  control('button').removeAttribute('hidden');
  expect(read()).toEqual(['button Save', 'button Save (2)']);
  control('button').setAttribute('hidden', '');
  expect(read()).toEqual([null, 'button Save']);
});

test('a field is known by the name of the box around it', () => {
  page(
    '<div data-testid="search"><input aria-label="Search"></div><div role="switch" aria-label="Sound"><input type="checkbox"></div>'
  );
  expect(read()).toEqual([null, 'switch Sound', null]);
});
