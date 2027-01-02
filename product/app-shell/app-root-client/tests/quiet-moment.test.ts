import { afterEach, expect, test } from 'bun:test';
import { appQuietMoment } from '@product/app-root-client/quiet-moment';
import { watchQuietMoment } from '@product/app-root-client/web-quiet-moment';
import { fireEvent } from '@solidjs/testing-library';

afterEach(() => document.body.replaceChildren());

function open(pathname = '/') {
  let now = 0;
  const page = watchQuietMoment(document, () => now);
  const target = Object.assign(new EventTarget(), { location: { pathname } });
  return {
    page,
    moment: appQuietMoment(page, target),
    at: (ms: number) => {
      now = ms;
    },
  };
}

function field(tag: 'input' | 'textarea', type?: string) {
  const element = document.createElement(tag);
  if (type && element instanceof HTMLInputElement) element.type = type;
  document.body.append(element);
  return element;
}

test('any touch starts the pause again until the page is closed', () => {
  const { page, moment, at } = open();
  at(5_000);
  expect(moment.idleMs()).toBe(5_000);
  fireEvent.pointerMove(document.body);
  expect(moment.idleMs()).toBe(0);
  page.stop();
  at(9_000);
  fireEvent.pointerMove(document.body);
  expect(moment.idleMs()).toBe(4_000);
});

test('unsent words are kept until they are sent, cleared or left behind', () => {
  const { page, moment } = open();
  const message = field('textarea');
  message.value = 'filled in by the app';
  expect(moment.wouldLose()).toBe(false);
  message.value = 'see you at eight';
  fireEvent.input(message);
  expect(moment.wouldLose()).toBe(true);
  message.value = '';
  expect(moment.wouldLose()).toBe(false);
  message.value = 'again';
  fireEvent.input(message);
  message.remove();
  expect(moment.wouldLose()).toBe(false);
  page.stop();
});

test('a volume slider is not a draft', () => {
  const { page, moment } = open();
  const slider = field('input', 'range');
  slider.value = '40';
  fireEvent.input(slider);
  expect(moment.wouldLose()).toBe(false);
  page.stop();
});

test('a match, an open dialog and a focused field each need a longer pause', () => {
  const home = open();
  expect(home.moment.isBusy()).toBe(false);
  const input = field('input');
  input.focus();
  expect(home.moment.isBusy()).toBe(true);
  input.blur();
  expect(home.moment.isBusy()).toBe(false);
  const dialog = document.createElement('div');
  document.body.append(dialog);
  dialog.setAttribute('role', 'dialog');
  expect(home.moment.isBusy()).toBe(true);
  home.page.stop();
  const match = open('/space/one');
  dialog.remove();
  expect(match.moment.isBusy()).toBe(true);
  match.page.stop();
});
