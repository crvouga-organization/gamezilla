import { afterEach, expect, test } from 'bun:test';
import { holdActivity } from '@product/app-env-client/activity-hold';
import { markAppBroken } from '@product/app-root-client/app-broken';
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

test('a match, an open dialog and a focused field each count as being used', () => {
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

test('an empty field left focused stops counting after a minute, a filled one never', () => {
  const { page, moment, at } = open('/search');
  const search = field('input', 'search');
  search.focus();
  at(59_999);
  expect(moment.isBusy()).toBe(true);
  at(60_000);
  expect(moment.isBusy()).toBe(false);
  search.value = 'forks';
  expect(moment.isBusy()).toBe(true);
  page.stop();
});

test('only screens without unsaved state are resting places, and a held match keeps even those busy', () => {
  for (const place of [
    '/',
    '/search',
    '/notifications',
    '/profile',
    '/more',
    '/more/sound',
  ])
    expect(open(place).moment.isBusy()).toBe(false);
  for (const place of [
    '/space/one',
    '/result/board',
    '/profile/edit',
    '/more/account/providers',
    '/new',
  ])
    expect(open(place).moment.isBusy()).toBe(true);
  const { moment } = open();
  const release = holdActivity();
  expect(moment.isBusy()).toBe(true);
  release();
  release();
  expect(moment.isBusy()).toBe(false);
});

test('every kind of typed words is a draft, except a search which is only in use', () => {
  const { page, moment } = open();
  for (const type of ['text', 'email', 'password', 'tel', 'url', 'number']) {
    const input = field('input', type);
    input.value = '7';
    fireEvent.input(input);
    expect(moment.wouldLose()).toBe(true);
    input.remove();
  }
  const search = field('input', 'search');
  search.value = 'forks';
  fireEvent.input(search);
  expect([moment.wouldLose(), moment.isBusy()]).toEqual([false, true]);
  page.stop();
});

test('a crash screen is known until it is left', () => {
  const { moment } = open();
  const recover = markAppBroken();
  expect(moment.isBroken()).toBe(true);
  recover();
  expect(moment.isBroken()).toBe(false);
});
