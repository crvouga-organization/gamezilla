import { describe, expect, mock, test } from 'bun:test';
import {
  type SpaceGameFit,
  spaceGameFit,
  spaceGameFitDimmed,
  spaceGameFitWithBots,
} from '@pkgs/space-ui-client-ts/space-game-fit';
import { SpaceShell } from '@pkgs/space-ui-client-ts/space-shell';
import type { SpacePerson } from '@pkgs/space-ui-client-ts/visit';
import { fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { renderUi } from './render';

function hoistedTheHostFillsMissingSeatsWithBots() {
  expect(spaceGameFitWithBots({ counts: [4], bots: true }, 2)).toEqual({
    kind: 'bots',
    target: 4,
    bots: 2,
  });
  expect(spaceGameFitDimmed({ kind: 'bots', target: 4, bots: 2 })).toBe(false);
  expect(spaceGameFitDimmed({ kind: 'needs', target: 4 })).toBe(true);
  expect(spaceGameFitDimmed({ kind: 'tooMany', max: 2 })).toBe(false);
  expect(spaceGameFitDimmed({ kind: 'solo' })).toBe(false);
}

describe('spaceGameFit', () => {
  const cases: readonly [SpaceGameFit['kind'], SpaceGameFit][] = [
    ['fits', spaceGameFit({ counts: [2, 3, 4], bots: false }, 2)],
    ['bots', spaceGameFitWithBots({ counts: [4], bots: true }, 2)],
    ['needs', spaceGameFit({ counts: [4], bots: true }, 2)],
    ['solo', spaceGameFitWithBots({ counts: [1], bots: false }, 2)],
    ['tooMany', spaceGameFitWithBots({ counts: [2], bots: false }, 3)],
  ];
  test.each(cases)('%p', (kind, fit) => {
    expect(fit.kind).toBe(kind);
  });

  test(
    'the host fills missing seats with bots; only unplayable games dim',
    hoistedTheHostFillsMissingSeatsWithBots
  );
});

describe('SpaceShell', () => {
  test.each(['stopper', 'leaver'] as const)(
    'a %s sees one destructive action',
    (viewer) => {
      const leave = mock();
      const stop = mock();
      renderUi(() => (
        <SpaceShell
          spaceName="Game night"
          onBack={mock()}
          onMembers={mock()}
          onMinimize={mock()}
          onLeave={leave}
          onStop={viewer === 'stopper' ? stop : undefined}
        >
          <p>{'Board'}</p>
        </SpaceShell>
      ));
      const host = viewer === 'stopper';
      expect(
        screen.queryByRole('button', {
          name: host ? 'Leave space' : 'Stop space',
        })
      ).toBeNull();
      fireEvent.click(
        screen.getByRole('button', {
          name: host ? 'Stop space' : 'Leave space',
        })
      );
      expect(host ? stop : leave).toHaveBeenCalledTimes(1);
    }
  );
});

test('presence follows viewers and extra devices independently of game seats', () => {
  const me: SpacePerson = { id: 'me', kind: 'person', name: 'Sam', you: true };
  const [people, setPeople] = createSignal<readonly SpacePerson[]>([
    me,
    { id: 'bot', kind: 'bot', name: 'Robot' },
    { id: 'empty', kind: 'openSeat', name: 'Seat' },
  ]);
  const open = mock();
  renderUi(() => (
    <SpaceShell
      spaceName="Game night"
      people={people()}
      onMembers={open}
      onBack={mock()}
      onMinimize={mock()}
      onLeave={mock()}
    >
      <p>{'Board'}</p>
    </SpaceShell>
  ));
  const button = () =>
    screen.getByRole('button', { name: 'People in this space' });
  expect(button().getAttribute('aria-description')).toBeNull();
  const mirror = { ...me, deviceCount: 2 };
  setPeople([mirror]);
  flush();
  expect(button().title).toContain('2 devices');
  expect(button().textContent).toContain('2');
  setPeople([
    mirror,
    { id: 'friend', kind: 'person', name: 'Lee', status: 'watching' },
  ]);
  flush();
  expect(button().title).toContain('Lee');
  expect(button().textContent).toContain('3');
  fireEvent.click(button());
  expect(open).toHaveBeenCalledTimes(1);
  setPeople([me]);
  flush();
  expect(button().getAttribute('aria-description')).toBeNull();
});
