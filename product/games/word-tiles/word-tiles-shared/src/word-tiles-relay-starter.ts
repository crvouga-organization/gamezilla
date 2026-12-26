import type {
  BundledPuzzle,
  BundledPuzzlePack,
} from '@platform/turn-game-shared/game-puzzle-packs';
import { DEFAULT_LEXICON_KEY } from './word-tiles-lexicon';
import { EMPTY_BOARD } from './word-tiles-position';
import { encodePuzzle } from './word-tiles-puzzle';
import { RULESET } from './word-tiles-ruleset';

function relay(
  input: Omit<BundledPuzzle, 'definition'> & {
    readonly racks: readonly [string, string, string];
    readonly target: number;
  }
): BundledPuzzle {
  const {
    racks: [rack, second, third],
    target,
    ...details
  } = input;
  return {
    ...details,
    definition: encodePuzzle({
      ruleset: RULESET.id,
      lexicon: DEFAULT_LEXICON_KEY,
      board: EMPTY_BOARD,
      rack,
      nextRacks: [second, third],
      target,
    }),
  };
}

export const THREE_RACK_RELAY_PACK: BundledPuzzlePack = {
  id: 'three-rack-relay',
  title: 'Three-rack relay',
  description:
    'Play once per rack. Your words stay on the board. Plan all three moves to beat the combined target.',
  puzzles: [
    relay({
      id: 'relay-hooks',
      title: 'Leave a hook',
      difficulty: 'Beginner',
      description:
        'Start at the star. Leave room to add an S on your last turn.',
      racks: ['CATDOGS', 'OPENART', 'SUNLIE?'],
      target: 21,
      witness: ['play:g8=0.h8=1.i8=2', 'play:i9=0.i10=2', 'play:j8=0'],
    }),
    relay({
      id: 'relay-corner',
      title: 'Corner turn',
      difficulty: 'Beginner',
      description:
        'Plan all three racks in sequence so later turns build onto earlier bonus lanes.',
      racks: ['OTETSIA', 'ELOEIAA', 'GIOALTO'],
      target: 54,
      witness: [
        'play:f8=0.g8=4.h8=3.i8=5.j8=6',
        'play:e7=6.f7=1.g7=5.h7=3',
        'play:e1=6.e2=5.e3=3.e4=4.e5=0.e6=1',
      ],
    }),
    relay({
      id: 'relay-double',
      title: 'Double cross',
      difficulty: 'Easy',
      description:
        'Plan all three racks in sequence so later turns build onto earlier bonus lanes.',
      racks: ['FSPERWN', 'EOENTEE', 'TDRIOTG'],
      target: 70,
      witness: [
        'play:f8=5.g8=4.h8=3.i8=6.j8=1',
        'play:e9=4.f9=6.g9=5.h9=3',
        'play:f10=1.g10=3.h10=6',
      ],
    }),
    relay({
      id: 'relay-echo',
      title: 'Echo chamber',
      difficulty: 'Easy',
      description:
        'Give the Z a letter bonus, then score it again by extending the word.',
      racks: ['ZOOKEAR', 'SPINATE', 'OWLWARD'],
      target: 90,
      witness: [
        'play:h8=3.i8=5.j8=0.k8=2.l8=1',
        'play:m8=0.m9=4.m10=1.m11=2.m12=6.m13=3.m14=5',
        'play:g14=4.h14=3.i14=2.j14=1.k14=0.l14=5',
      ],
    }),
    relay({
      id: 'relay-pivot',
      title: 'Pivot letter',
      difficulty: 'Easy',
      description:
        'Plan all three racks in sequence so later turns build onto earlier bonus lanes.',
      racks: ['UEGOASH', 'TXINROM', 'ADBAAUE'],
      target: 104,
      witness: [
        'play:f8=5.g8=4.h8=0.i8=2.j8=6',
        'play:e9=6.f9=2.g9=1.h9=0',
        'play:i7=4.j7=5.k7=2.l7=3.m7=1.n7=6',
      ],
    }),
    relay({
      id: 'relay-climb',
      title: 'Bonus ladder',
      difficulty: 'Medium',
      description:
        'Plan all three racks in sequence so later turns build onto earlier bonus lanes.',
      racks: ['CBII?R?', 'NYVPMED', 'TIZIOGE'],
      target: 139,
      witness: [
        'play:d8=5.e8=6U.f8=1.g8=3.h8=4D.i8=2.j8=0',
        'play:d9=5.e9=4.f9=1.g9=6',
        'play:h6=2.h7=6',
      ],
    }),
    relay({
      id: 'relay-parallel',
      title: 'Side by side',
      difficulty: 'Medium',
      description:
        'Lay a long opening word. Place the X where two words will share it.',
      racks: ['RETAINS', 'BOXEDUP', 'CLAMOUR'],
      target: 145,
      witness: [
        'play:f8=3.g8=5.h8=1.i8=6.j8=2.k8=0.l8=4',
        'play:k7=3.l7=2.m7=6.n7=1',
        'play:i1=0.i2=1.i3=2.i4=3.i5=4.i6=5.i7=6',
      ],
    }),
    relay({
      id: 'relay-twin',
      title: 'Twin alleys',
      difficulty: 'Medium',
      description:
        'Plan all three racks in sequence so later turns build onto earlier bonus lanes.',
      racks: ['NWPIILO', 'DATAEOL', 'BALIHEC'],
      target: 159,
      witness: [
        'play:g8=2.h8=5.i8=6.j8=1',
        'play:j7=3.k7=6.l7=1.m7=2.n7=4.o7=0',
        'play:o5=4.o6=3.o8=1.o9=0.o10=2.o11=5',
      ],
    }),
    relay({
      id: 'relay-anchor',
      title: 'Far anchor',
      difficulty: 'Medium',
      description:
        'Plan all three racks in sequence so later turns build onto earlier bonus lanes.',
      racks: ['JOIHREK', 'OSTSRYL', 'ELBVIOO'],
      target: 182,
      witness: [
        'play:f8=0.g8=1.h8=6.i8=5.j8=4',
        'play:k3=3.k4=2.k5=4.k6=0.k7=5.k8=1',
        'play:h5=6.i5=3.j5=0.l5=2.m5=5.n5=4.o5=1',
      ],
    }),
    relay({
      id: 'relay-bridge',
      title: 'Missing links',
      difficulty: 'Hard',
      description:
        'Use a blank to open a crossing for the next rack. Spend all seven tiles for a bonus.',
      racks: ['?TRAPLE', 'JOUNCES', 'SKATING'],
      target: 190,
      witness: [
        'play:e8=0A.f8=4.g8=1.h8=6.i8=2.j8=3.k8=5',
        'play:i3=4.i4=1.i5=3.i6=0.i7=2.i9=5.i10=6',
        'play:h4=6.j4=2.k4=3.l4=0.m4=1.n4=4.o4=5',
      ],
    }),
    relay({
      id: 'relay-surge',
      title: 'Late surge',
      difficulty: 'Hard',
      description:
        'Plan all three racks in sequence so later turns build onto earlier bonus lanes.',
      racks: ['XEOILCN', 'UIOZORU', 'AGIDDRN'],
      target: 208,
      witness: [
        'play:d8=4.e8=1.f8=0.g8=3.h8=5.i8=2.j8=6',
        'play:a9=4.b9=5.c9=3.d9=2',
        'play:a5=0.a6=6.a7=4.a8=5.a10=2.a11=3',
      ],
    }),
    relay({
      id: 'relay-edge',
      title: 'To the edge',
      difficulty: 'Hard',
      description:
        'Build toward the outer word bonuses. Reach a corner triple-word lane on turn three.',
      racks: ['QUIDATE', 'FROZEN?', 'JUMPERS'],
      target: 260,
      witness: [
        'play:h8=3.i8=2.j8=0.k8=1.l8=4.m8=5',
        'play:k9=5.k10=0.k11=1.k12=2.k13=3.k14=4.k15=6N',
        'play:n2=0.n3=1.n4=2.n5=3.n6=4.n7=5.n8=6',
      ],
    }),
  ],
};
