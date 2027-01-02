import { Section } from '@platform/ui-semantic-client/semantic-section';
import {
  FleetDiagram,
  type FleetVessel,
} from '@product/game-board-ui-client/fixtures/diagrams';
import { games } from '@product/game-ui-client/testing/examples/game-ids';
import type { JSX } from '@solidjs/web';
import { createSignal } from 'solid-js';

export const FLEET_STORY = {
  title: 'Battleship',
  goal: 'Arrange your fleet, then sink the other fleet first.',
  parameters: {
    storyRoute: {
      pathname: '/space/story-room',
      tab: false,
      spaceBody: 'shell',
      spaceTitle: 'Battleship',
    },
  },
} as const;

const PLACED: readonly FleetVessel[] = [
  { ship: 'carrier', name: 'Carrier', cells: ['b2', 'c2', 'd2', 'e2', 'f2'] },
  {
    ship: games.battleship,
    name: 'Battleship',
    cells: ['i3', 'i4', 'i5', 'i6'],
  },
  { ship: 'cruiser', name: 'Cruiser', cells: ['c5', 'c6', 'c7'] },
  { ship: 'submarine', name: 'Submarine', cells: ['e9', 'f9', 'g9'] },
];
const OCCUPIED = new Set(PLACED.flatMap((ship) => ship.cells));
const DESTROYER = { ship: 'destroyer', name: 'Destroyer' } as const;
export const READY_FLEET = 'f5 g5';

export type FleetState = 'choosing' | 'complete' | 'waiting' | 'watching';

export function createStoryFleet(state: FleetState, offline: () => boolean) {
  const watching = state === 'watching';
  const [ready, setReady] = createSignal(state === 'waiting');
  const [draft, setDraft] = createSignal(
    state === 'waiting' || state === 'complete' ? READY_FLEET : ''
  );
  const choosing = () => !watching && !ready();
  const locked = () => !choosing() || offline();
  const arrange = (next: string) => {
    if (!locked() && acceptStoryFleet(next) !== null) setDraft(next);
  };
  return {
    watching,
    ready,
    choosing,
    locked,
    arrange,
    draft: () => (watching ? null : draft()),
    complete: () => draft() !== '',
    shuffle: () => arrange(draft() === READY_FLEET ? 'a7 a8' : READY_FLEET),
    confirm: () => {
      if (!locked() && draft()) setReady(true);
    },
  };
}

function vessels(setup: string | null): readonly FleetVessel[] {
  if (setup === null) return [];
  const [bow, stern] = setup.split(' ');
  if (!bow || !stern) return PLACED;
  return [...PLACED, { ...DESTROYER, cells: [bow, stern] }];
}

function sternAt(bow: string, across: boolean): string | null {
  const files = 'abcdefghij';
  const file = bow.charAt(0);
  const row = Number(bow.slice(1));
  const column = files.indexOf(file);
  if (across ? column === 9 : row === 10) return null;
  const stern = across ? files.charAt(column + 1) + row : file + (row + 1);
  return OCCUPIED.has(bow) || OCCUPIED.has(stern) ? null : stern;
}

export function acceptStoryFleet(setup: string): string | null {
  const [bow, stern, extra] = setup.split(' ');
  if (!bow || !stern || extra !== undefined || !/^[a-j]([1-9]|10)$/.test(bow))
    return null;
  return sternAt(bow, bow.charAt(0) !== stern.charAt(0)) === stern
    ? setup
    : null;
}

export function StoryFleetBoard(props: {
  readonly testId: string;
  readonly setup: string | null;
  readonly locked: boolean;
  readonly onChange?: (setup: string) => void;
}): JSX.Element {
  const [across, setAcross] = createSignal(true);
  const placing = () => {
    if (props.locked || props.setup !== '' || !props.onChange) return undefined;
    return {
      ...DESTROYER,
      orientation: across() ? ('h' as const) : ('v' as const),
      detail: across()
        ? '2 cells across · Tap to rotate'
        : '2 cells down · Tap to rotate',
      rotate: () => setAcross((value) => !value),
      available: (bow: string) => sternAt(bow, across()) !== null,
      place: (bow: string) => {
        const stern = sternAt(bow, across());
        if (stern && !props.locked) props.onChange?.(bow + ' ' + stern);
      },
    };
  };
  return (
    <Section purpose="setup" testId={props.testId}>
      <FleetDiagram
        testId={props.testId}
        label={props.setup === null ? 'Fleet positions hidden' : 'Your waters'}
        ships={vessels(props.setup)}
        placing={placing()}
      />
    </Section>
  );
}
