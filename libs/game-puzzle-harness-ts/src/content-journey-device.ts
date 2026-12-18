import { Handles } from '@libs/test-ids-shared-ts/handles';
import type { Driver } from '@pkgs/ui-testing-root-shared-ts/driver';
import { ElementNotFoundError } from '@pkgs/ui-testing-root-shared-ts/element-not-found-error';
import { TimeoutError } from '@pkgs/ui-testing-root-shared-ts/timeout-error';

export type ContentJourneyDevice = { ui: Driver; timeoutMs: number };
export type PublishedJourneyContent = {
  documentId: string;
  revisionId: string;
  title: string;
};
export type ContentJourneyBoard = {
  edit(device: ContentJourneyDevice): Promise<void>;
  preview(device: ContentJourneyDevice): Promise<void>;
  solve(device: ContentJourneyDevice): Promise<void>;
};

type Place = {
  readonly root: string;
  readonly home: string;
  readonly row: string;
  readonly mark: string;
  readonly saved?: readonly [id: string, text: string];
};

export type ContentJourneySection = 'play' | 'build' | 'history';

const SECTIONS: Record<
  ContentJourneySection,
  { readonly choice: string; readonly mark: string }
> = {
  play: {
    choice: Handles.gameChoiceSettings('puzzle-library'),
    mark: 'content-play-packs',
  },
  build: {
    choice: Handles.gameChoice('puzzle-build'),
    mark: 'content-library-mine',
  },
  history: {
    choice: Handles.gameChoice('puzzle-history'),
    mark: 'content-library-history',
  },
};

const LIBRARY = {
  root: 'content-library',
  home: SECTIONS.build.mark,
};
const BUILDER = {
  root: 'content-author',
  home: 'content-author-stage',
  saved: ['content-draft-save-status', 'Saved on this device.'],
} as const;
const ATTEMPT = {
  root: 'content-attempt',
  home: 'content-open-progress',
  saved: ['content-position-save-status', 'Progress saved on this device.'],
} as const;

const PLACES = {
  playtests: {
    ...LIBRARY,
    row: 'content-library-tab-playtests',
    mark: 'content-library-playtests',
  },
  details: {
    ...BUILDER,
    row: 'content-author-open-details',
    mark: 'content-author-details',
  },
  board: {
    ...BUILDER,
    row: BUILDER.home,
    mark: BUILDER.home,
  },
  preview: {
    ...BUILDER,
    row: 'content-preview',
    mark: 'content-author-preview',
  },
  publish: {
    ...BUILDER,
    row: 'content-open-publish',
    mark: 'content-author-publish',
  },
  copies: {
    ...BUILDER,
    row: 'content-open-copies',
    mark: 'content-author-copies',
  },
  progress: {
    ...ATTEMPT,
    row: 'content-open-progress',
    mark: 'content-attempt-progress',
  },
} as const satisfies Record<string, Place>;

export type ContentJourneyPlace = keyof typeof PLACES;

const HELD: readonly (readonly [RegExp, ContentJourneyPlace])[] = [
  [/^content-(title|description|difficulty|details-done)$/, 'details'],
  [
    /^content-(add-puzzle-|pack-item-|create-in-pack$|open-pack-puzzle$|pack-order$|pack-menu$|pack-up$|pack-down$|pack-remove$|undo-draft-edit$|redo-draft-edit$)/,
    'board',
  ],
  [/^content-preview-puzzle-/, 'preview'],
  [
    /^content-(validate|publish|validation-passed|validation-step|publication-status|publication-steps|publication-pending|start-playtest|open-playtest|withdraw|proof)$/,
    'publish',
  ],
  [/^content-use-copy-(?!confirm$|dismiss$)/, 'copies'],
  [
    /^content-(attempt-complete|attempt-solved-before|next-puzzle|return-pack|return-builder)$/,
    'progress',
  ],
  [/^content-position-(?!save-status$|confirm$|dismiss$)/, 'progress'],
];

const SECTION_HELD: readonly (readonly [RegExp, ContentJourneySection])[] = [
  [/^content-(published-|more-published$|bundled-)/, 'play'],
  [/^content-(draft-(?!save-status$)|create-puzzle$|create-pack$)/, 'build'],
  [/^content-library-tab-playtests$/, 'build'],
  [/^content-attempt-(?!rules-changed$|complete$|solved-before$)/, 'history'],
];

export function contentSectionOf(id: string): ContentJourneySection | null {
  return SECTION_HELD.find(([shape]) => shape.test(id))?.[1] ?? null;
}

export function contentPlaceOf(id: string): ContentJourneyPlace | null {
  return HELD.find(([shape]) => shape.test(id))?.[1] ?? null;
}

type Stage = {
  readonly root: string;
  readonly home: string;
  readonly saved?: readonly [id: string, text: string];
};

async function waitUntilSaved(
  device: ContentJourneyDevice,
  stage: Stage
): Promise<void> {
  if (stage.saved === undefined) return;
  const [id, text] = stage.saved;
  await device.ui.get(id).expect.text(text, { ...device, exact: false });
}

const HUB_HELD: readonly (readonly [RegExp, Stage])[] = [
  [
    /^content-(author-open-details|author-next|author-leave|open-waiting|preview|open-publish|open-copies|view-publication)$/,
    BUILDER,
  ],
  [
    /^content-(undo|redo|restart|open-restart|open-progress|board-next-puzzle)$/,
    ATTEMPT,
  ],
];

function subpagesOf(stage: Stage): readonly string[] {
  return Object.values(PLACES)
    .filter((place) => place.root === stage.root && place.mark !== stage.home)
    .map((place) => place.mark);
}

async function visibleSubpage(
  device: ContentJourneyDevice,
  stage: Stage
): Promise<string | undefined> {
  for (const mark of subpagesOf(stage))
    if (await device.ui.get(mark).isVisible()) return mark;
  return undefined;
}

async function visibleAnySubpage(
  device: ContentJourneyDevice
): Promise<string | undefined> {
  for (const stage of [LIBRARY, BUILDER, ATTEMPT]) {
    const found = await visibleSubpage(device, stage);
    if (found !== undefined) return found;
  }
  return undefined;
}

async function tapBackFromSubpage(
  device: ContentJourneyDevice,
  subpage: string,
  visibleOr: readonly string[]
): Promise<void> {
  const ui = device.ui;
  const stepDone =
    subpage === 'content-author-preview' &&
    !(await ui.get('content-step-done').isVisible());
  await ui.get(Handles.navBack).wait('enabled', device);
  await ui.get(Handles.navBack).tap(device);
  await ui.get(subpage).wait('hidden', {
    ...device,
    visibleOr: stepDone ? [...visibleOr, 'content-step-done'] : visibleOr,
  });
}

async function showHub(
  device: ContentJourneyDevice,
  stage: Stage
): Promise<void> {
  const ui = device.ui;
  for (let steps = 0; steps < 3; steps += 1) {
    if (await ui.get(stage.home).isVisible()) return;
    await waitUntilSaved(device, stage);
    if (stage.root === ATTEMPT.root) {
      if (!(await ui.get('game-result-close').isVisible())) {
        await ui.get(Handles.navBack).tap(device);
      }
      const home = ui.get(stage.home);
      await home.wait('visible', {
        ...device,
        visibleOr: ['game-result-close'],
      });
      if (await ui.get('game-result-close').isVisible()) {
        await ui.get('game-result-close').tap(device);
      }
      await home.expect.visible(device);
      return;
    }
    const subpage = await visibleSubpage(device, stage);
    if (subpage !== undefined) {
      await tapBackFromSubpage(device, subpage, [stage.home]);
      continue;
    }
    await ui.get(Handles.navBack).wait('enabled', device);
    await ui.get(Handles.navBack).tap(device);
    await ui.get(stage.home).expect.visible(device);
  }
  await ui.get(stage.home).expect.visible(device);
}

const SETTLED = [
  'content-library',
  'content-author',
  'content-attempt',
  'content-edition',
];

const SECTION_STEPS = 8;

export function contentControlDisappeared(error: unknown): boolean {
  return (
    error instanceof ElementNotFoundError ||
    error instanceof TimeoutError ||
    (error instanceof Error && error.message.endsWith('the element is gone'))
  );
}

async function confirmExit(device: ContentJourneyDevice): Promise<boolean> {
  const exit = device.ui.get('game-back-confirm');
  if (!(await exit.isVisible())) return false;
  await exit.tap(device);
  return true;
}

async function tapSectionChoice(
  device: ContentJourneyDevice,
  choice: string,
  mark: string
): Promise<void> {
  const { ui } = device;
  const reachedSection = () =>
    ui.get(mark).wait('visible', { ...device, visibleOr: SETTLED });
  try {
    await ui.get(choice).tap(device);
  } catch (error) {
    if (!contentControlDisappeared(error)) throw error;
    await reachedSection().catch(() => {
      throw error;
    });
    return;
  }
  await reachedSection();
}

async function stepBackTowardSection(
  device: ContentJourneyDevice,
  choice: string,
  mark: string
): Promise<void> {
  const { ui } = device;
  const subpage = await visibleAnySubpage(device);
  if (subpage !== undefined) {
    await tapBackFromSubpage(device, subpage, [
      mark,
      choice,
      'game-back-confirm',
    ]);
    return;
  }
  const leaving = await visibleRoot(device);
  const targets =
    leaving === undefined
      ? []
      : [mark, choice, ...(await leaveTargets(device, leaving))];
  await ui.get(Handles.navBack).wait('enabled', device);
  await ui.get(Handles.navBack).tap(device);
  if (leaving !== undefined)
    await ui.get(leaving).wait('hidden', {
      ...device,
      visibleOr: targets,
    });
}

export async function openContentSection(
  device: ContentJourneyDevice,
  section: ContentJourneySection
): Promise<void> {
  const ui = device.ui;
  const { choice, mark } = SECTIONS[section];
  for (let steps = 0; steps < SECTION_STEPS; steps += 1) {
    await ui
      .get(mark)
      .wait('visible', { ...device, visibleOr: [choice, ...SETTLED] });
    if (await ui.get(mark).isVisible()) return;
    if (await confirmExit(device)) continue;
    if (await ui.get(choice).isVisible()) {
      await tapSectionChoice(device, choice, mark);
      continue;
    }
    for (const stage of [BUILDER, ATTEMPT])
      if (await ui.get(stage.root).isVisible())
        await waitUntilSaved(device, stage);
    const result = ui.get('game-result-close');
    if (await result.isVisible()) {
      await result.tap(device);
      await result.expect.hidden(device);
      continue;
    }
    await stepBackTowardSection(device, choice, mark);
  }
  await ui.get(mark).expect.visible(device);
}

export async function openContentPlace(
  device: ContentJourneyDevice,
  place: ContentJourneyPlace
): Promise<void> {
  const held: Place = PLACES[place];
  const { root, row, mark } = held;
  const ui = device.ui;
  if (root === LIBRARY.root) await openContentSection(device, 'build');
  await ui.get(root).expect.visible(device);
  if (await ui.get(mark).isVisible()) return;
  await showHub(device, held);
  if (row === mark) return;
  await ui.get(row).wait('enabled', device);
  await ui.get(row).tap(device);
  await ui.get(mark).expect.visible(device);
}

export async function showContentHome(
  device: ContentJourneyDevice
): Promise<void> {
  for (const stage of [BUILDER, ATTEMPT]) {
    if (!(await device.ui.get(stage.root).isVisible())) continue;
    await showHub(device, stage);
    return;
  }
}

async function visibleRoot(
  device: ContentJourneyDevice
): Promise<string | undefined> {
  for (const root of SETTLED)
    if (await device.ui.get(root).isVisible()) return root;
  return undefined;
}

async function leaveTargets(
  device: ContentJourneyDevice,
  leaving: string
): Promise<readonly string[]> {
  const targets = ['game-back-confirm'];
  if (
    leaving === BUILDER.root &&
    !(await device.ui.get('content-pack-order').isVisible())
  )
    targets.push('content-pack-order');
  return targets;
}

export async function leaveContentStage(
  device: ContentJourneyDevice
): Promise<void> {
  await showContentHome(device);
  const leaving = await visibleRoot(device);
  const targets =
    leaving === undefined ? [] : await leaveTargets(device, leaving);
  await device.ui.get(Handles.navBack).wait('enabled', device);
  await device.ui.get(Handles.navBack).tap(device);
  if (leaving !== undefined)
    await device.ui.get(leaving).wait('hidden', {
      ...device,
      visibleOr: targets,
    });
  await confirmExit(device);
}

async function showHubControl(
  device: ContentJourneyDevice,
  id: string
): Promise<void> {
  const stage = HUB_HELD.find(([shape]) => shape.test(id))?.[1];
  if (stage === undefined) return;
  await device.ui
    .get(id)
    .wait('visible', { ...device, visibleOr: [stage.root] })
    .catch(() => undefined);
  if (await device.ui.get(id).isVisible()) return;
  if (await device.ui.get(stage.root).isVisible()) await showHub(device, stage);
}

export async function showContentControl(
  device: ContentJourneyDevice,
  id: string,
  place: ContentJourneyPlace | null = contentPlaceOf(id)
): Promise<void> {
  const section = place === null ? contentSectionOf(id) : null;
  if (section !== null) {
    if (await device.ui.get(id).isVisible()) return;
    await openContentSection(device, section);
    if (id === PLACES.playtests.row) return;
    if (section === 'history' && !(await device.ui.get(id).isVisible())) {
      await device.ui
        .get(id)
        .wait('visible', device)
        .catch(() => openContentPlace(device, 'playtests'));
    }
    return;
  }
  if (place === null) {
    await showHubControl(device, id);
    return;
  }
  const { root } = PLACES[place];
  await device.ui
    .get(id)
    .wait('visible', { ...device, visibleOr: [root] })
    .catch(() => undefined);
  if (await device.ui.get(id).isVisible()) return;
  if (!(await device.ui.get(root).isVisible())) return;
  await openContentPlace(device, place);
}

export async function contentTap(
  device: ContentJourneyDevice,
  id: string,
  place?: ContentJourneyPlace
): Promise<void> {
  await showContentControl(device, id, place);
  await device.ui.get(id).wait('enabled', device);
  await device.ui.get(id).tap(device);
}

export async function contentAttribute(
  device: ContentJourneyDevice,
  id: string,
  attribute: string
): Promise<string> {
  await showContentControl(device, id);
  await device.ui.get(id).expect.visible(device);
  const value = await device.ui.get(id).attribute(attribute);
  if (value === null || value === '')
    throw new Error(`${id} does not identify its ${attribute}`);
  return value;
}

export async function contentInput(
  device: ContentJourneyDevice,
  id: string,
  value: string
): Promise<void> {
  await showContentControl(device, id);
  await device.ui.get(id).clear();
  await device.ui.get(id).input(value, device);
}

export async function contentExpectText(
  device: ContentJourneyDevice,
  id: string,
  text: string,
  exact = false
): Promise<void> {
  await showContentControl(device, id);
  await device.ui.get(id).expect.text(text, { ...device, exact });
}

export async function openContentDetails(
  device: ContentJourneyDevice
): Promise<void> {
  await openContentPlace(device, 'details');
  await device.ui.get('content-title').expect.visible(device);
}
