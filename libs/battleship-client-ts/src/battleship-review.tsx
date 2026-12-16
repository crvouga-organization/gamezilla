import { chooseBattleshipShot } from '@libs/battleship-shared-ts/battleship-bot';
import { battleshipCues } from '@libs/battleship-shared-ts/battleship-cues';
import {
  decodeBattleshipPosition,
  readBattleshipPosition,
} from '@libs/battleship-shared-ts/battleship-position';
import {
  initPracticeSession,
  normalizePracticeOrigin,
  playablePracticeLine,
  restartPracticeSession,
  seededPrng,
  stepPracticeSession,
  undoPracticeSession,
} from '@libs/battleship-shared-ts/battleship-practice';
import {
  evaluateBattleshipShot,
  suggestBattleshipShot,
} from '@libs/battleship-shared-ts/battleship-shot-review';
import { t } from '@lingui/core/macro';
import { useClock, useTimers } from '@pkgs/clock-client-ts/solid';
import {
  GameActivity,
  Playfield,
  PlaySession,
} from '@pkgs/game-ui-client-ts/game-activity';
import { TurnActions } from '@pkgs/game-ui-client-ts/game-command';
import { Side } from '@pkgs/game-ui-client-ts/participants';
import { useGameCuePort } from '@pkgs/turn-game-client-ts/game-cue-port';
import type {
  CompanionRemark,
  GameCompanion,
  MoveVerdict,
} from '@pkgs/turn-game-shared-ts/game-companion';
import type {
  GameCompanionTip,
  GameStudyProps,
  PracticeLine,
} from '@pkgs/turn-game-shared-ts/game-presentation';
import { requireTwoPlayerSide } from '@pkgs/turn-game-shared-ts/game-rules';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import {
  createEffect,
  createMemo,
  createSignal,
  Show,
  untrack,
} from 'solid-js';
import { BattleshipBoard } from './battleship-board';
import {
  battleshipCompanionTip,
  explainShotAlternative,
  explainShotVerdict,
  formatShotProposal,
  formatShotSuggestionSteps,
} from './battleship-companion';

const BATTLESHIP_ID = 'battleship';

function buildVerdict(
  before: string,
  action: string,
  label: string,
  ply: number
): MoveVerdict | null {
  const battle = readBattleshipPosition(before);
  const d = evaluateBattleshipShot(before, action);
  if (battle === null || d === null) return null;
  const message = explainShotVerdict(d);
  const best = formatShotProposal(d.bestProposal);
  return {
    ply,
    side: battle.turn,
    label,
    grade: d.grade,
    firstSeatShare: d.firstSeatShare,
    score: '',
    accuracy: d.accuracy,
    better:
      d.regret && d.bestProposal !== action
        ? {
            action: d.bestProposal,
            label: best,
            reason: explainShotAlternative(d),
          }
        : null,
    message,
    mood: d.mood,
    remarks: d.notable
      ? [
          {
            topic: d.topic,
            cells: [d.cell],
            minimumTurns: 1,
            tone: d.regret ? 'critique' : 'praise',
            mood: d.mood,
            lines: [message],
          },
        ]
      : [],
  };
}

function guideRemark(tip: GameCompanionTip | null): CompanionRemark {
  const source: GameCompanionTip = tip ?? {
    topic: 'fleetSearch',
    mood: 'curious',
    message: t`Spread shots on a checkerboard, then finish every hit before wandering back to open water.`,
  };
  return {
    topic: source.topic,
    ...(source.cells ? { cells: source.cells } : {}),
    mood: source.mood,
    lines: [source.message],
    minimumTurns: 0,
    tone: 'guide',
  };
}

export const battleshipCompanion: GameCompanion = {
  review: ({ moves, from = 0 }) => {
    let ply = from;
    return {
      total: moves.length,
      think: () => true,
      next: () => {
        const move = moves[ply];
        if (!move) return null;
        ply++;
        const action =
          move.action ?? readBattleshipPosition(move.after)?.actions.at(-1);
        return action === undefined
          ? null
          : buildVerdict(move.before, action, move.label, ply);
      },
    };
  },
  suggest: (position) => {
    const s = suggestBattleshipShot(position);
    return s === null
      ? null
      : {
          action: s.action,
          label: formatShotProposal(s.action),
          steps: formatShotSuggestionSteps(s),
        };
  },
  greet: () => guideRemark(null),
  watch: (position) => {
    const battle = readBattleshipPosition(position);
    if (battle === null) return [];
    if (battle.winner !== null) return [];
    const tip = battleshipCompanionTip(position, battle.turn);
    return tip && tip.topic !== 'fleetSearch' ? [guideRemark(tip)] : [];
  },
  outlook: (position, viewer) =>
    guideRemark(battleshipCompanionTip(position, viewer)),
  reading: () => ({
    mood: 'thinking',
    message: t`Mapping open lanes, parity strides, and lingering hits…`,
  }),
  recap: ({ verdicts, viewer }) => {
    const turning = verdicts.find(
      (m) => m.better !== null && (viewer === null || viewer === m.side)
    );
    if (turning === undefined) {
      return {
        mood: 'pleased',
        message: t`Clean searching across the fleet. Step through shots to review placement density.`,
      };
    }
    const ply = turning.ply;
    return {
      mood: 'curious',
      message: t`Revisit shot ${ply}. Check how unresolved hits and dead pockets shaped that choice.`,
    };
  },
};

function builtInExercises(): readonly PracticeLine[] {
  return [
    {
      position: 'bs:1:e5:hit,a1:miss,f5:hit,a2:miss',
      actions: ['d5'],
      title: t`Extend an aligned hit`,
      explanation: t`Hits at E5 and F5 lock the axis horizontally. Probe D5 or G5 next.`,
    },
    {
      position: 'bs:1:d4:hit,a1:miss',
      actions: ['d5'],
      title: t`Finish before wandering`,
      explanation: t`Probe an orthogonal neighbor of D4 instead of firing back into open water.`,
    },
    {
      position:
        'bs:1:i10:hit,j1:miss,j10:sunk:destroyer:i10+j10,j2:miss,c1:miss,j3:miss,a2:miss,j4:miss,b2:miss,j5:miss',
      actions: ['d4'],
      title: t`Avoid dead pockets`,
      explanation: t`With Destroyer sunk, ships need 3+ squares. Skip sealed pockets like A1-B1.`,
    },
  ];
}

function dispatchPracticeShot(args: {
  readonly session: ReturnType<typeof initPracticeSession>;
  readonly setSession: (next: ReturnType<typeof initPracticeSession>) => void;
  readonly port: ReturnType<typeof useGameCuePort>;
  readonly before: string;
  readonly proposal: string;
  readonly mover: 'viewer' | 'opponent';
  readonly goal?: string | undefined;
}): void {
  const next = stepPracticeSession({
    session: args.session,
    before: args.before,
    proposal: args.proposal,
    goal: args.goal,
  });
  if (next === null) return;
  args.setSession(next);
  for (const cue of battleshipCues({
    before: args.before,
    after: next.state,
    action: null,
    mover: args.mover,
  }))
    args.port.play(cue);
  if (decodeBattleshipPosition(next.state).winner !== null)
    args.port.play(args.mover === 'viewer' ? 'win' : 'lose');
}

function usePracticeBotReply(args: {
  readonly pending: () => boolean;
  readonly state: () => string;
  readonly prng: () => number;
  readonly reply: (before: string, proposal: string) => void;
}) {
  const timers = useTimers();
  createEffect(args.pending, (waiting) => {
    if (!waiting) return;
    const before = args.state();
    const id = timers.setTimeout(
      () =>
        untrack(() => {
          const next = chooseBattleshipShot(before, 'medium', args.prng);
          if (next !== null) args.reply(before, next);
        }),
      220
    );
    return () => timers.clearTimeout(id);
  });
}

function createPracticeCommands(args: {
  readonly origin: () => string;
  readonly session: () => ReturnType<typeof initPracticeSession>;
  readonly setSession: (
    next:
      | ReturnType<typeof initPracticeSession>
      | ((
          cur: ReturnType<typeof initPracticeSession>
        ) => ReturnType<typeof initPracticeSession>)
  ) => void;
  readonly viewer: () => 'white' | 'black';
  readonly canPlay: () => boolean;
  readonly exercise: () => PracticeLine | null;
  readonly port: ReturnType<typeof useGameCuePort>;
}) {
  return {
    suggest: () => {
      if (!args.canPlay()) return;
      const line = args.exercise();
      const curState = args.session().state;
      const target =
        line !== null && curState === args.origin() && line.actions[0]
          ? line.actions[0]
          : (battleshipCompanion.suggest(curState)?.action ?? null);
      args.setSession((cur) => ({ ...cur, hint: target }));
      args.port.play('puzzle-hint');
    },
    undo: () => {
      const prior = undoPracticeSession(args.session(), args.viewer());
      if (prior !== null) args.setSession(prior);
    },
    restart: () =>
      args.setSession((cur) => restartPracticeSession(cur, args.origin())),
    shoot: (proposal: string) => {
      if (args.canPlay())
        dispatchPracticeShot({
          session: args.session(),
          setSession: args.setSession,
          port: args.port,
          before: args.session().state,
          proposal,
          mover: 'viewer',
          goal: args.exercise()?.actions[0],
        });
    },
  };
}

function usePracticeController(
  origin: () => string,
  exercise: () => PracticeLine | null
) {
  const port = useGameCuePort();
  const clock = useClock();
  const [session, setSession] = createSignal(
    initPracticeSession(untrack(origin), clock.now())
  );
  const viewer = createMemo(() =>
    requireTwoPlayerSide(decodeBattleshipPosition(origin()).turn)
  );
  const battle = createMemo(() => decodeBattleshipPosition(session().state));
  const canPlay = () => battle().winner === null && battle().turn === viewer();
  createEffect(origin, (nextOrigin) => {
    setSession((cur) =>
      initPracticeSession(
        nextOrigin,
        clock.now() + nextOrigin.length,
        cur.syncKey + 1
      )
    );
  });
  usePracticeBotReply({
    pending: () => battle().winner === null && battle().turn !== viewer(),
    state: () => session().state,
    prng: seededPrng(clock.now() + 97),
    reply: (before, proposal) =>
      dispatchPracticeShot({
        session: session(),
        setSession,
        port,
        before,
        proposal,
        mover: 'opponent',
      }),
  });
  return {
    origin,
    session,
    battle,
    viewer,
    canPlay,
    ...createPracticeCommands({
      origin,
      session,
      setSession,
      viewer,
      canPlay,
      exercise,
      port,
    }),
  };
}

function studyStatusText(
  model: ReturnType<typeof usePracticeController>,
  exercise: PracticeLine | null
): string {
  const battle = model.battle();
  if (battle.winner !== null) {
    return battle.winner === model.viewer()
      ? t`Fleet sunk! Reset or advance to practice another search.`
      : t`Opponent sank your fleet first. Undo to try another sequence.`;
  }
  const activeHint = model.session().hint;
  if (model.canPlay() && activeHint !== null) {
    const formatted = formatShotProposal(activeHint);
    return t`Try ${formatted} to maximize coverage.`;
  }
  if (exercise !== null) {
    return model.session().solved
      ? exercise.explanation
      : t`Find the strongest target square.`;
  }
  return model.canPlay()
    ? t`Fire at high-probability lanes and finish every hit.`
    : t`Opponent firing back…`;
}

function buildStudyOps(
  model: ReturnType<typeof usePracticeController>,
  hasMultiple: boolean,
  onNext: () => void
) {
  const changed = model.session().history.length > 0;
  const rows: readonly (readonly [
    string,
    'suggest-move' | 'undo' | 'restart' | 'take-control',
    string,
    () => void,
    boolean,
  ])[] = [
    ['hint', 'suggest-move', t`Hint`, model.suggest, model.canPlay()],
    ['undo', 'undo', t`Undo`, model.undo, changed],
    ['restart', 'restart', t`Restart`, model.restart, changed],
    ...(hasMultiple
      ? [['next', 'take-control', t`Next exercise`, onNext, true] as const]
      : []),
  ];
  return rows.map(([id, intent, label, run, enabled]) => ({
    id,
    intent,
    label,
    testId: `rematch-${id}`,
    run,
    enabled,
  }));
}

function StudyHeader(props: {
  readonly model: ReturnType<typeof usePracticeController>;
  readonly exercise: PracticeLine | null;
  readonly index: number;
  readonly total: number;
}) {
  return (
    <Section purpose="turn">
      <Side player={{ gameId: BATTLESHIP_ID, side: props.model.viewer() }} />
      <Show when={props.exercise}>
        {(item) => (
          <Narrative purpose="metadata">
            {props.total > 1
              ? `${item().title} · ${props.index + 1} of ${props.total}`
              : item().title}
          </Narrative>
        )}
      </Show>
      <Narrative purpose="instruction">
        {studyStatusText(props.model, props.exercise)}
      </Narrative>
    </Section>
  );
}

function useStudyDeck(props: GameStudyProps) {
  const deck = createMemo(() => {
    const custom = (props.exercises ?? []).filter((line) =>
      playablePracticeLine(line.position, line.actions)
    );
    if (custom.length > 0) return custom;
    return props.position === undefined ? builtInExercises() : [];
  });
  const [index, setIndex] = createSignal(0);
  createEffect(deck, () => {
    setIndex(0);
  });
  const exercise = createMemo(() => deck()[index()] ?? null);
  return {
    deck,
    index,
    exercise,
    next: () =>
      setIndex((i) => (deck().length > 0 ? (i + 1) % deck().length : 0)),
  };
}

/** Practice board for Battleship: search high-density lanes, finish aligned hits, or replay from a spot. */
export function BattleshipStudy(props: GameStudyProps): JSX.Element {
  const study = useStudyDeck(props);
  const model = usePracticeController(
    () => normalizePracticeOrigin(study.exercise()?.position ?? props.position),
    study.exercise
  );
  return (
    <GameActivity
      activity="practice"
      startMove={decodeBattleshipPosition(model.origin()).actions.length + 1}
      review={props.onExit}
    >
      <PlaySession
        task="practice"
        status={
          <StudyHeader
            model={model}
            exercise={study.exercise()}
            index={study.index()}
            total={study.deck().length}
          />
        }
        commands={
          <TurnActions
            scope="practice"
            name={t`Practice controls`}
            operations={buildStudyOps(
              model,
              study.deck().length > 1,
              study.next
            )}
          />
        }
      >
        <Playfield source="practice">
          <BattleshipBoard
            position={model.session().state}
            lastAction={null}
            orientation={model.viewer()}
            interactive={model.canPlay()}
            sound={false}
            syncKey={model.session().syncKey}
            onAction={model.shoot}
            testId="rematch-board"
            setup={model.session().fleets.ownSetup}
            hand={null}
            committed={[]}
            commitment={null}
            suggested={model.session().hint}
          />
        </Playfield>
      </PlaySession>
    </GameActivity>
  );
}
