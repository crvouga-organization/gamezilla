import { expect, test } from 'bun:test';
import {
  type SpaceScreen,
  spaceScreenOf,
} from '@product/spaces-harness/space-screen-read';
import { Handles } from '@product/test-ids-shared/handles';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { fakeProductHarness } from './fake-product-harness';

const EXITS: readonly string[] = [Handles.spaceStop, Handles.spaceLeave];

function screenHarness(handles: readonly string[]): ProductHarness {
  const shown = new Set(handles.filter((handle) => !EXITS.includes(handle)));
  const exits = handles.filter((handle) => EXITS.includes(handle));
  if (shown.has(Handles.spaceClose)) shown.add(Handles.spaceSettings);
  const inSettings = [
    Handles.spaceManagementTabs,
    Handles.spaceMembersClose,
    ...exits,
  ];
  const tap = async (handle: string): Promise<void> => {
    if (handle === Handles.spaceSettings)
      for (const each of inSettings) shown.add(each);
    if (handle === Handles.spaceMembersClose)
      for (const each of inSettings) shown.delete(each);
    if (handle === Handles.spaceMembersButton)
      shown.add(Handles.spaceMembersClose);
  };
  return fakeProductHarness({
    actors: new Map([
      [
        'bob',
        {
          ui: {
            get: (handle: string) => ({
              layout: async () => null,
              isVisible: async () => shown.has(handle),
              tap: () => tap(handle),
              expect: {
                visible: async () => expect(shown.has(handle)).toBe(true),
                hidden: async () => expect(shown.has(handle)).toBe(false),
              },
            }),
          },
        },
      ],
    ]),
  });
}

const SCREENS: readonly {
  readonly title: string;
  readonly handles: readonly string[];
  readonly expected: SpaceScreen;
}[] = [
  { title: 'opening lobby', handles: [Handles.spaceStart], expected: 'lobby' },
  {
    title: 'browsing lobby',
    handles: [Handles.spacesListReady],
    expected: 'lobby',
  },
  { title: 'another screen', handles: [], expected: 'elsewhere' },
  {
    title: 'host in their space',
    handles: [Handles.spaceClose, Handles.spaceStop, Handles.spaceLeave],
    expected: 'space',
  },
  {
    title: 'guest on the game screen',
    handles: [Handles.navBack, Handles.spaceClose, Handles.spaceLeave],
    expected: 'droppedOut',
  },
];

test.each(SCREENS)(
  'global offline status preserves the location of $title',
  async ({ handles, expected }) => {
    // regression: global-offline-status-misclassifies-space-screen
    const s = screenHarness([Handles.statusConnectionMissing, ...handles]);
    expect(await spaceScreenOf(s, 'bob')).toBe(expected);
  }
);

test.each([
  { title: 'host', exit: Handles.spaceStop, expected: 'viewingPresence' },
  { title: 'guest', exit: Handles.spaceLeave, expected: 'droppedOut' },
] as const)(
  'a $title looking at the people in the space is placed without losing the list',
  async ({ exit, expected }) => {
    // regression: space-menu-read-under-people-list
    const s = screenHarness([
      Handles.statusConnectionMissing,
      Handles.spaceClose,
      Handles.spaceMembersClose,
      exit,
    ]);
    expect(await spaceScreenOf(s, 'bob')).toBe(expected);
    const ui = s.actors.get('bob')?.ui;
    expect(await ui?.get(Handles.spaceMembersClose).isVisible()).toBe(true);
  }
);
