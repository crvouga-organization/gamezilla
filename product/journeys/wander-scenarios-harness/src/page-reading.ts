/// <reference lib="dom" />

import { present } from '@platform/assert-shared/present';
import { visibilityOf } from '@platform/ui-testing-shared/dom-inventory';
import { hasInventory } from '@platform/ui-testing-shared/inventory';
import { canTap } from '@platform/ui-testing-solid-dom-client/dom-actionability';
import type { Device } from '@product/journey-scenarios-harness/cast';
import { withoutNames } from '@product/journey-scenarios-harness/cast';
import { Handles } from '@product/test-ids-shared/handles';
import { OpeningHandles } from '@product/test-ids-shared/opening-handles';
import { actorUi } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { FIELDS, type Looks, nameWhatHasNoName } from './nameless-controls';

const BOARDS = '[role="application"][data-testid]';
const CELL_OF_A_BOARD = '[data-companion-cell]';
const FEEDBACK_IS_NOT_PART_OF_THIS_WORLD = `[data-testid="${Handles.settingsReportBug}"]`;
const MAY_DO_NOTHING = [
  '[aria-selected="true"]',
  '[aria-checked="true"]',
  '[aria-pressed="true"]',
  '[aria-current]:not([aria-current="false"])',
  'input:checked',
  'a[href^="mailto:"]',
  'a[href^="http"]',
  '[data-component="ModalScrim"]',
  '[data-testid^="stripe-mock-"]',
  '[data-testid^="oauth-mock-"]',
  CELL_OF_A_BOARD,
  FEEDBACK_IS_NOT_PART_OF_THIS_WORLD,
].join(', ');
const COVERS =
  '[data-component="ModalScrim"], [data-component="FloatingMenuBackdrop"]';
const OUTSIDE = 'outside';
const WAITING = '[data-component="LoadingState"], [aria-busy="true"]';
const UNEXPLAINED = '[data-unexplained]';
const FAILED_READ = '[data-failed-read]';
const SYNC_IS_PAUSED = `[data-testid="${OpeningHandles.statusWorkOffline}"]`;
const SOURCE_TEXT = 'pre, code';
const RAW_VALUE =
  /\bundefined\b|\bNaN\b|\[object \w+\]|\bInvalid Date\b|^null$/;
const IDENTITY =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f-]+|(?=[a-z]*\d)[0-9a-z]{12,}|\d+/gi;

export type FailedRead = {
  readonly says: string;
  readonly retry: string;
};

export type Page = {
  readonly path: string;
  readonly screen: string;
  readonly controls: readonly string[];
  readonly quiet: readonly string[];
  readonly boards: readonly string[];
  readonly fields: readonly string[];
  readonly alerts: readonly string[];
  readonly unexplained: readonly string[];
  readonly waits: readonly string[];
  readonly rawValues: readonly string[];
  readonly failedReads: readonly FailedRead[];
  readonly isSyncPaused: boolean;
};

export function kindOf(text: string): string {
  return withoutNames(text).replace(IDENTITY, '#');
}

function testIdOf(element: Element): string {
  return element.closest('[data-testid]')?.getAttribute('data-testid') ?? '';
}

function nameOf(element: Element): string {
  return (
    element.getAttribute('data-testid') ??
    element.getAttribute('data-component') ??
    element.tagName.toLowerCase()
  );
}

export function whatFieldsHold(): readonly string[] {
  return [
    ...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
      FIELDS
    ),
  ].map(
    (field) => `${field.value} ${String('checked' in field && field.checked)}`
  );
}

function nameTheOutside(): readonly string[] {
  const covers = [...document.querySelectorAll(COVERS)];
  const top = covers
    .filter((cover) => cover.closest('[inert], [data-ending-style]') === null)
    .at(-1);
  for (const cover of covers)
    if (cover !== top && testIdOf(cover) === OUTSIDE)
      cover.removeAttribute('data-testid');
  if (top === undefined) return [];
  if (testIdOf(top) !== OUTSIDE) top.setAttribute('data-testid', OUTSIDE);
  if (top.hasAttribute('aria-hidden')) top.removeAttribute('aria-hidden');
  return [OUTSIDE];
}

function ownTexts({ childNodes }: Element): readonly string[] {
  return [...childNodes].flatMap((node) =>
    node.nodeType === Node.TEXT_NODE ? [node.nodeValue?.trim() ?? ''] : []
  );
}

function rawValuesIn(visible: Looks): readonly string[] {
  const shows = (element: Element): boolean =>
    element.closest(SOURCE_TEXT) === null && visible(element);
  return [...document.body.querySelectorAll('*')].flatMap((element) => {
    const raw = ownTexts(element).filter((text) => RAW_VALUE.test(text));
    return raw.length > 0 && shows(element) ? raw : [];
  });
}

function failedReadsIn(visible: Looks): readonly FailedRead[] {
  return [...document.querySelectorAll(FAILED_READ)]
    .filter(visible)
    .flatMap((failure) => {
      const retry = failure.querySelector('button');
      return retry === null
        ? []
        : [{ says: failure.textContent.trim(), retry: testIdOf(retry) }];
    });
}

function unique(items: readonly string[]): readonly string[] {
  return [...new Set(items)];
}

export async function readPage(
  s: ProductHarness,
  device: Device
): Promise<Page> {
  const ui = await actorUi(s, device);
  if (!hasInventory(ui)) throw new Error('nobody can look at this screen');
  await ui.activate?.();
  const visible = visibilityOf(document);
  nameWhatHasNoName(visible);
  const outside = nameTheOutside();
  const { screen, pressables, inputs, errors } = await ui.inventory();
  return {
    path: await present(s.actors.get(device), device).currentPath(),
    screen: screen ?? 'no screen',
    controls: unique([...pressables.map(({ testId }) => testId), ...outside]),
    quiet: [...document.querySelectorAll(MAY_DO_NOTHING)].map(testIdOf),
    boards: [...document.querySelectorAll(BOARDS)]
      .filter((board) => visible(board) && canTap(board, [document]))
      .map(testIdOf),
    fields: unique(inputs.map(({ testId }) => testId)),
    alerts: errors,
    unexplained: [...document.querySelectorAll(UNEXPLAINED)]
      .filter(visible)
      .map((failure) => failure.textContent.trim()),
    waits: [...document.querySelectorAll(WAITING)].filter(visible).map(nameOf),
    rawValues: rawValuesIn(visible),
    failedReads: failedReadsIn(visible),
    isSyncPaused: document.querySelector(SYNC_IS_PAUSED) !== null,
  };
}
