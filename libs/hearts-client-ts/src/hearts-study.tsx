import {
  stepHearts,
  writeHeartsAction,
} from '@libs/hearts-shared-ts/hearts-actions';
import { heartsBots } from '@libs/hearts-shared-ts/hearts-bot';
import {
  type Card,
  DECK,
  parseCards,
  sortCards,
  writeCards,
} from '@libs/hearts-shared-ts/hearts-cards';
import { heartsCues } from '@libs/hearts-shared-ts/hearts-cues';
import { suggestHardMove } from '@libs/hearts-shared-ts/hearts-hard-bot';
import {
  decodeHearts,
  encodeHearts,
  type HeartsPosition,
  passTarget,
  SEATS,
  type Seat,
  sideOfSeat,
} from '@libs/hearts-shared-ts/hearts-position';
import { HEARTS_ID } from '@libs/hearts-shared-ts/hearts-rules';
import {
  dealScores,
  legalCards,
  matchOver,
  playedBy,
  seatToPlay,
  takenPoints,
} from '@libs/hearts-shared-ts/hearts-tricks';
import { t } from '@lingui/core/macro';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { useTimers } from '@pkgs/clock-client-ts/solid';
import {
  GameActivity,
  Playfield,
  PlaySession,
} from '@pkgs/game-ui-client-ts/game-activity';
import { TurnActions } from '@pkgs/game-ui-client-ts/game-command';
import { Side } from '@pkgs/game-ui-client-ts/participants';
import { useGameCuePort } from '@pkgs/turn-game-client-ts/game-cue-port';
import type {
  GameStudyProps,
  PracticeLine,
} from '@pkgs/turn-game-shared-ts/game-presentation';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import { createEffect, createMemo, createSignal, Show } from 'solid-js';
import { HeartsBoard } from './hearts-board';
import { cardName } from './hearts-copy';

type HandMap = Record<Seat, Card[]>;
type StudySnapshot = {
  readonly position: HeartsPosition;
  readonly hands: HandMap;
};

const BUILTIN_POSITIONS = {
  dodgeQueen: encodeHearts({
    deal: 1,
    phase: 'play',
    scores: [0, 0, 0, 0],
    lead: 0,
    plays: ['2C', '6C', '4C', '5C', '2S', '3S', '4S'],
    last: null,
  }),
  duckFourth: encodeHearts({
    deal: 1,
    phase: 'play',
    scores: [0, 0, 0, 0],
    lead: 0,
    plays: ['2C', '3C', '4C', '5C', '2D', '2H', '9D', '3D', '4H', 'KH', '8H'],
    last: null,
  }),
  blockMoon: encodeHearts({
    deal: 1,
    phase: 'play',
    scores: [0, 0, 0, 0],
    lead: 0,
    plays: ['2C', '3C', '4C', '5C', '2S', 'QS', 'KS', '3S', '9D', '7H', '8D'],
    last: null,
  }),
} as const;

const CURATED_SOUTH_HANDS: Readonly<Record<string, readonly Card[]>> = {
  [BUILTIN_POSITIONS.dodgeQueen]: ['6S', 'TS', 'QS', '4D', '8D'],
  [BUILTIN_POSITIONS.duckFourth]: ['5H', 'AH', '6S', '7D', 'TC'],
  [BUILTIN_POSITIONS.blockMoon]: ['2D', 'KD', '6S', '8H', 'TC'],
};

function builtInExercises(): readonly PracticeLine[] {
  return [
    {
      position: BUILTIN_POSITIONS.dodgeQueen,
      actions: ['TS'],
      title: t`Dodge your own queen`,
      explanation: t`Ten of spades takes a clean trick safely while avoiding thirteen points.`,
    },
    {
      position: BUILTIN_POSITIONS.duckFourth,
      actions: ['5H'],
      title: t`Duck under in fourth seat`,
      explanation: t`Five of hearts stays beneath the king so East keeps the penalty cards.`,
    },
    {
      position: BUILTIN_POSITIONS.blockMoon,
      actions: ['KD'],
      title: t`Block the moon shooter`,
      explanation: t`West holds every point so far—overtake with the king of diamonds to deny the point.`,
    },
  ];
}

function validExercises(
  exercises: readonly PracticeLine[] | undefined
): readonly PracticeLine[] {
  return (exercises ?? []).filter((line) => {
    const pos = decodeHearts(line.position);
    return pos !== null && pos.phase !== 'done';
  });
}

function dealHandsFor(position: HeartsPosition): HandMap {
  const fixedSouth = [...(CURATED_SOUTH_HANDS[encodeHearts(position)] ?? [])];
  const used = new Set<Card>([...position.plays, ...fixedSouth]);
  const pool = DECK.filter((card) => !used.has(card));
  const hands: HandMap = { 0: [...fixedSouth], 1: [], 2: [], 3: [] };
  let cursor = 0;
  for (const seat of SEATS) {
    const extra = seat === 0 ? fixedSouth.length : 0;
    const need = Math.max(0, 13 - playedBy(position, seat).length - extra);
    for (let i = 0; i < need && cursor < pool.length; i += 1) {
      hands[seat].push(present(pool[cursor], 'pool card'));
      cursor += 1;
    }
    hands[seat] = sortCards(hands[seat]);
  }
  return hands;
}

function twoOfClubsOwner(hands: HandMap): Seat {
  for (const seat of SEATS) {
    if (hands[seat].includes('2C')) return seat;
  }
  return 0;
}

function applyPassSnapshot(
  snap: StudySnapshot,
  viewerCards: readonly Card[]
): StudySnapshot | null {
  if (snap.position.phase !== 'pass' || viewerCards.length !== 3) return null;
  const posText = encodeHearts(snap.position);
  const passed: Record<Seat, readonly Card[]> = {
    0: [...viewerCards],
    1: [],
    2: [],
    3: [],
  };
  for (const seat of [1, 2, 3] as const) {
    const pick = heartsBots.choose(
      posText,
      'hard',
      () => 0,
      writeCards(snap.hands[seat])
    );
    passed[seat] = parseCards(pick ?? '') ?? [];
  }
  const nextHands: HandMap = { 0: [], 1: [], 2: [], 3: [] };
  for (const seat of SEATS) {
    nextHands[seat] = snap.hands[seat].filter((c) => !passed[seat].includes(c));
  }
  for (const seat of SEATS) {
    const target = passTarget(seat, snap.position.deal);
    nextHands[target] = sortCards([...nextHands[target], ...passed[seat]]);
  }
  const step = stepHearts(
    snap.position,
    writeHeartsAction({
      kind: 'pass',
      lead: twoOfClubsOwner(nextHands),
      format: snap.position.format,
    })
  );
  return step ? { position: step.position, hands: nextHands } : null;
}

function applyCardSnapshot(
  snap: StudySnapshot,
  seat: Seat,
  card: Card
): StudySnapshot | null {
  if (!legalCards(snap.position, seat, snap.hands[seat]).includes(card)) {
    return null;
  }
  const nextHands: HandMap = {
    0: [...snap.hands[0]],
    1: [...snap.hands[1]],
    2: [...snap.hands[2]],
    3: [...snap.hands[3]],
  };
  nextHands[seat] = nextHands[seat].filter((c) => c !== card);
  let action: string = card;
  if (snap.position.plays.length === 51) {
    const ended = { ...snap.position, plays: [...snap.position.plays, card] };
    const added = dealScores(takenPoints(ended), snap.position.format);
    const total = snap.position.scores.map((s, i) => s + (added[i] ?? 0));
    if (!matchOver(total, snap.position.format)) action = `${card}+deal:white`;
  }
  const step = stepHearts(snap.position, action);
  if (!step) return null;
  return {
    position: step.position,
    hands:
      step.position.deal !== snap.position.deal
        ? dealHandsFor(step.position)
        : nextHands,
  };
}

function undoTargetIndex(stack: readonly StudySnapshot[]): number {
  for (let i = stack.length - 2; i >= 0; i -= 1) {
    const pos = stack[i]?.position;
    if (pos && (pos.phase === 'pass' || seatToPlay(pos) === 0)) return i;
  }
  return 0;
}

function useStudyBotReply(
  pendingBot: () => StudySnapshot | null,
  stepTo: (before: StudySnapshot, next: StudySnapshot, action: string) => void
): void {
  const timers = useTimers();
  createEffect(pendingBot, (snap) => {
    if (!snap) return;
    const timer = timers.setTimeout(() => {
      const seat = seatToPlay(snap.position);
      if (seat === null || seat === 0) return;
      const choice = heartsBots.choose(
        encodeHearts(snap.position),
        'hard',
        () => 0,
        writeCards(snap.hands[seat])
      );
      const card = parseCards(choice ?? '')?.[0];
      if (!card) return;
      const next = applyCardSnapshot(snap, seat, card);
      if (next) stepTo(snap, next, card);
    }, 280);
    return () => timers.clearTimeout(timer);
  });
}

function useStudyState(position: () => string) {
  const start = createMemo((): StudySnapshot => {
    const decoded =
      decodeHearts(position()) ?? decodeHearts(BUILTIN_POSITIONS.dodgeQueen);
    const pos = present(decoded, 'study start position');
    return { position: pos, hands: dealHandsFor(pos) };
  });
  const [stack, setStack] = createSignal<readonly StudySnapshot[]>(() => [
    start(),
  ]);
  const [hint, setHint] = createSignal<string | null>(() => {
    start();
    return null;
  });
  const [solved, setSolved] = createSignal(() => {
    start();
    return false;
  });
  const current = () => present(stack().at(-1), 'study snapshot');
  const canPlay = () => {
    const pos = current().position;
    return (
      pos.phase === 'pass' || (pos.phase === 'play' && seatToPlay(pos) === 0)
    );
  };
  return {
    start,
    stack,
    setStack,
    hint,
    setHint,
    solved,
    setSolved,
    current,
    canPlay,
  };
}

function useStudyStep(
  state: ReturnType<typeof useStudyState>,
  port: ReturnType<typeof useGameCuePort>
) {
  const pendingBot = () => {
    const snap = state.current();
    const seat = seatToPlay(snap.position);
    return snap.position.phase === 'play' && seat !== null && seat !== 0
      ? snap
      : null;
  };
  const stepTo = (
    before: StudySnapshot,
    next: StudySnapshot,
    action: string
  ) => {
    const mover =
      before.position.phase === 'pass' || seatToPlay(before.position) === 0
        ? 'viewer'
        : 'opponent';
    for (const cue of heartsCues({
      before: encodeHearts(before.position),
      after: encodeHearts(next.position),
      action,
      mover,
    })) {
      port.play(cue);
    }
    state.setHint(null);
    state.setStack((prev) => [...prev, next]);
  };
  useStudyBotReply(pendingBot, stepTo);
  return stepTo;
}

function useStudyModel(
  position: () => string,
  exercise: () => PracticeLine | null,
  deck: {
    readonly index: () => number;
    readonly count: () => number;
    readonly next: () => void;
  }
) {
  const port = useGameCuePort();
  const state = useStudyState(position);
  const stepTo = useStudyStep(state, port);
  const onAction = (action: string) => {
    if (!state.canPlay()) return;
    const snap = state.current();
    const cards = parseCards(action);
    if (!cards) return;
    const next =
      snap.position.phase === 'pass'
        ? applyPassSnapshot(snap, cards)
        : cards[0]
          ? applyCardSnapshot(snap, 0, cards[0])
          : null;
    if (!next) return;
    if (exercise()?.actions[state.stack().length - 1] === action) {
      state.setSolved(true);
    }
    stepTo(snap, next, action);
  };
  const suggest = () => {
    if (!state.canPlay()) return;
    const snap = state.current();
    const pick = suggestHardMove(snap.position, snap.hands[0]);
    if (!pick) return;
    state.setHint(pick.action);
    port.play('puzzle-hint');
  };
  const reset = (undo: boolean) => {
    state.setHint(null);
    state.setSolved(false);
    if (!undo) {
      state.setStack([state.start()]);
      return;
    }
    const target = undoTargetIndex(state.stack());
    state.setStack((prev) => prev.slice(0, target + 1));
  };
  return {
    ...state,
    changed: () => state.stack().length > 1,
    moveCount: () => state.current().position.plays.length + 1,
    exercise,
    exerciseIndex: deck.index,
    exerciseCount: deck.count,
    nextExercise: deck.next,
    suggest,
    reset,
    onAction,
  };
}

function studyStatusText(model: ReturnType<typeof useStudyModel>): string {
  const pos = model.current().position;
  if (pos.phase === 'done') return t`Deal complete. Lowest score wins.`;
  const hint = model.hint();
  if (model.canPlay() && hint !== null) {
    const label = (parseCards(hint) ?? []).map(cardName).join(', ');
    return t`Try ${label}.`;
  }
  const ex = model.exercise();
  if (model.solved() && ex?.explanation) return ex.explanation;
  if (!model.canPlay()) return t`Table is playing…`;
  return pos.phase === 'pass'
    ? t`Your pass · Select three cards`
    : t`Your turn · Play a legal card`;
}

function StudyStatus(props: {
  readonly model: ReturnType<typeof useStudyModel>;
}) {
  const activeSide = () => {
    const seat = seatToPlay(props.model.current().position);
    return seat === null ? 'white' : sideOfSeat(seat);
  };
  return (
    <Section purpose="turn">
      <Side player={{ gameId: HEARTS_ID, side: activeSide() }} />
      <Show when={props.model.exercise()} keyed>
        {(ex) => (
          <Narrative purpose="metadata">
            {props.model.exerciseCount() > 1
              ? `${ex.title} · ${props.model.exerciseIndex() + 1} of ${props.model.exerciseCount()}`
              : ex.title}
          </Narrative>
        )}
      </Show>
      <Narrative purpose="instruction">
        {studyStatusText(props.model)}
      </Narrative>
    </Section>
  );
}

function StudyCommands(props: {
  readonly model: ReturnType<typeof useStudyModel>;
}) {
  const ops = () => [
    {
      id: 'hint',
      intent: 'suggest-move' as const,
      label: t`Hint`,
      testId: 'study-hint',
      run: props.model.suggest,
      enabled: props.model.canPlay(),
    },
    {
      id: 'undo',
      intent: 'undo' as const,
      label: t`Undo`,
      testId: 'study-undo',
      run: () => props.model.reset(true),
      enabled: props.model.changed(),
    },
    {
      id: 'restart',
      intent: 'restart' as const,
      label: t`Restart`,
      testId: 'study-restart',
      run: () => props.model.reset(false),
      enabled: props.model.changed(),
    },
    ...(props.model.exerciseCount() > 1
      ? [
          {
            id: 'next',
            intent: 'take-control' as const,
            label: t`Next exercise`,
            testId: 'study-next',
            run: props.model.nextExercise,
            enabled: true,
          },
        ]
      : []),
  ];
  return (
    <TurnActions scope="practice" name={t`Study controls`} operations={ops()} />
  );
}

export function HeartsStudy(props: GameStudyProps): JSX.Element {
  const provided = createMemo(() => validExercises(props.exercises));
  const deck = createMemo(() => {
    const custom = provided();
    if (custom.length > 0) return custom;
    return props.position === undefined ||
      decodeHearts(props.position)?.phase === 'done'
      ? builtInExercises()
      : [];
  });
  const [index, setIndex] = createSignal(() => {
    deck();
    return 0;
  });
  const activeExercise = createMemo(() => deck()[index()] ?? null);
  const position = () =>
    activeExercise()?.position ??
    props.position ??
    BUILTIN_POSITIONS.dodgeQueen;
  const model = useStudyModel(position, activeExercise, {
    index,
    count: () => deck().length,
    next: () =>
      setIndex((i) => (deck().length > 0 ? (i + 1) % deck().length : 0)),
  });
  return (
    <GameActivity
      activity="practice"
      startMove={model.moveCount()}
      review={props.onExit}
    >
      <PlaySession
        task="practice"
        status={<StudyStatus model={model} />}
        commands={<StudyCommands model={model} />}
      >
        <Playfield source="practice">
          <HeartsBoard
            position={encodeHearts(model.current().position)}
            orientation="white"
            interactive={model.canPlay()}
            hand={writeCards(model.current().hands[0])}
            setup={null}
            committed={[]}
            commitment={null}
            syncKey={model.moveCount()}
            suggested={model.hint()}
            testId="study-board"
            onAction={model.onAction}
          />
        </Playfield>
      </PlaySession>
    </GameActivity>
  );
}
