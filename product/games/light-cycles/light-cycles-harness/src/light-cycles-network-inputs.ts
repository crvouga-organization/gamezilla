import type { LightCyclesSeat } from '@libs/light-cycles-shared-ts/light-cycles-config';
import fc from 'fast-check';
import type { ForgeryKind } from './light-cycles-network-forgery';
import type { LightCyclesPeerId } from './light-cycles-network-world';
import type { SteerStyle } from './light-cycles-steering-policy';

const peer = fc.constantFrom<LightCyclesPeerId>(
  'alice',
  'bob',
  'carol',
  'dave',
  'erin'
);

export const NETWORK_INPUTS = {
  steerRider: {
    weight: 5,
    args: fc.tuple(
      fc.constantFrom<LightCyclesSeat>('white', 'black', 'red', 'blue'),
      fc.constantFrom<SteerStyle>('valid', 'reversed', 'burst')
    ),
  },
  forgeCommand: {
    weight: 3,
    args: fc.tuple(
      fc.constantFrom<ForgeryKind>(
        'spectator',
        'other-seat',
        'intruder',
        'unauthenticated',
        'stale-round',
        'stale-basis',
        'future-basis',
        'stale-epoch',
        'retry'
      )
    ),
  },
  advanceArena: {
    weight: 3,
    args: fc.tuple(fc.integer({ min: 100, max: 4000 })),
  },
  dropConnection: { weight: 2, args: fc.tuple(peer) },
  restoreConnection: { weight: 1, args: fc.tuple(peer) },
  replaceConnection: { weight: 1, args: fc.tuple(peer) },
  impairLink: {
    weight: 1,
    args: fc.tuple(
      peer,
      fc.integer({ min: 0, max: 150 }),
      fc.integer({ min: 0, max: 60 })
    ),
  },
  holdSnapshots: {
    weight: 1,
    args: fc.tuple(peer, fc.constantFrom(300, 1200)),
  },
  stallAuthority: {
    weight: 1,
    args: fc.tuple(fc.constantFrom(150, 400, 1000)),
  },
  joinLateSpectator: { weight: 1, args: fc.tuple() },
};
