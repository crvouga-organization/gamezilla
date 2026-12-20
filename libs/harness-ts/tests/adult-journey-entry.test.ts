import { expect, test } from 'bun:test';
import { runInNewContext } from 'node:vm';
import { adultJourneyEntry } from '@libs/harness-ts/adult-journey-entry';

test('an adult stack actor can enter an already loaded page without closing an open choice', () => {
  const chosen: string[] = [];
  const window = {};
  const entry = {
    querySelector: (selector: string) => ({
      open: selector === 'details',
      click: () => chosen.push(selector),
    }),
  };
  runInNewContext(adultJourneyEntry('https://web.example'), {
    document: { readyState: 'complete', querySelector: () => entry },
    window: Object.assign(window, { top: window }),
    location: { origin: 'https://web.example' },
  });
  expect(chosen).toEqual(['[data-online-choice]']);
});

test('adult entry waits for the online control to be enabled', () => {
  const window = {};
  const clicked: string[] = [];
  const button = { disabled: true, click: () => clicked.push('button') };
  let notify = () => {};
  class Observer {
    constructor(callback: () => void) {
      notify = callback;
    }
    observe(target: unknown) {
      expect(target).toBe(button);
    }
    disconnect() {
      clicked.push('disconnect');
    }
  }
  const entry = {
    querySelector: (selector: string) =>
      selector === '[data-online-choice]'
        ? button
        : { click: () => clicked.push(selector) },
  };
  runInNewContext(adultJourneyEntry('https://web.example'), {
    document: { readyState: 'interactive', querySelector: () => entry },
    window: Object.assign(window, { top: window }),
    location: { origin: 'https://web.example' },
    MutationObserver: Observer,
  });
  notify();
  expect(clicked).toEqual(['summary']);
  button.disabled = false;
  notify();
  expect(clicked).toEqual(['summary', 'disconnect', 'button']);
});
