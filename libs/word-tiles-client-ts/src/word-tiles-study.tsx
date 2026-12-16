import { wordTilesCues } from '@libs/word-tiles-shared-ts/word-tiles-cues';
import { DEFAULT_LEXICON_KEY } from '@libs/word-tiles-shared-ts/word-tiles-lexicon';
import {
  decodePosition,
  encodePosition,
  newPosition,
  type WordTilesPosition,
} from '@libs/word-tiles-shared-ts/word-tiles-position';
import {
  WORD_TILES_RULES,
  wordTilesBots,
  wordTilesHands,
} from '@libs/word-tiles-shared-ts/word-tiles-rules';
import { WORD_TILES_IDS } from '@libs/word-tiles-shared-ts/word-tiles-ruleset';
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
import type { CompanionSuggestion } from '@pkgs/turn-game-shared-ts/game-companion';
import type { GameStudyProps } from '@pkgs/turn-game-shared-ts/game-presentation';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { useRandom } from '@pkgs/uuid-client-ts/solid';
import type { JSX } from '@solidjs/web';
import { createEffect, createMemo, createSignal } from 'solid-js';
import { useWordTilesLexicon } from './use-word-tiles-lexicon';
import { WordTilesBoard } from './word-tiles-board';
import { wordTilesCompanion } from './word-tiles-review';

type PracticeSnapshot = {
  readonly position: string;
  readonly hidden: string;
  readonly history: string;
  readonly lastAction: string | null;
};

const rules = WORD_TILES_RULES[2];
const SIDES = present(rules.sides, 'word tiles 2p sides');
const INITIAL_STUDY_POSITION = encodePosition(
  newPosition(2, DEFAULT_LEXICON_KEY)
);

function startSnapshot(
  sourcePosition: string | undefined,
  random: () => number
): PracticeSnapshot {
  const decoded = sourcePosition ? decodePosition(sourcePosition) : null;
  const base =
    decoded?.seats === 2 && decoded.ended === null
      ? encodePosition(decoded)
      : INITIAL_STUDY_POSITION;
  return {
    position: base,
    hidden: wordTilesHands.deal(base, random),
    history: '',
    lastAction: null,
  };
}

function positionOf(snapshot: PracticeSnapshot): WordTilesPosition {
  return (
    decodePosition(snapshot.position) ?? newPosition(2, DEFAULT_LEXICON_KEY)
  );
}

function useStudyBotReply(
  pending: () => PracticeSnapshot | null,
  random: () => number,
  applyAction: (snapshot: PracticeSnapshot, proposal: string) => void
): void {
  const timers = useTimers();
  createEffect(pending, (current) => {
    if (!current) return;
    const timer = timers.setTimeout(() => {
      const pos = positionOf(current);
      const side = present(SIDES[pos.turn], 'bot side');
      const botHand = wordTilesHands.hand(current.hidden, side);
      const proposal = wordTilesBots.choose(
        current.position,
        'medium',
        random,
        botHand
      );
      if (proposal !== null) applyAction(current, proposal);
    }, 420);
    return () => timers.clearTimeout(timer);
  });
}

function nextFrame(
  before: PracticeSnapshot,
  proposal: string,
  mover: 'viewer' | 'opponent',
  cues: ReturnType<typeof useGameCuePort>
): PracticeSnapshot | null {
  const resolution = wordTilesHands.resolve(
    before.position,
    proposal,
    before.hidden
  );
  if ('refusal' in resolution) return null;
  const next = rules.play(
    before.position,
    resolution.action,
    before.history,
    []
  );
  if (next === null) return null;
  for (const cue of wordTilesCues({
    before: before.position,
    after: next.position,
    action: resolution.action,
    mover,
  }))
    cues.play(cue);
  return {
    position: next.position,
    hidden: resolution.hidden,
    history: next.history,
    lastAction: resolution.action,
  };
}

function steppedBackFrames(
  all: readonly PracticeSnapshot[],
  undo: boolean,
  viewerTurn: boolean
): readonly PracticeSnapshot[] {
  if (!undo) return [];
  const stepBack = all.length >= 3 && viewerTurn ? 2 : 1;
  const next = all.slice(0, Math.max(1, all.length - stepBack));
  return next.length <= 1 ? [] : next;
}

function usePracticeFrames(sourcePosition: () => string | undefined) {
  const random = useRandom();
  const initial = createMemo(() => startSnapshot(sourcePosition(), random));
  const [extra, setExtra] = createSignal<readonly PracticeSnapshot[]>([]);
  const [hint, setHint] = createSignal<CompanionSuggestion | null>(null);
  createEffect(initial, () => {
    setHint(null);
    setExtra([]);
  });
  return {
    random,
    initial,
    frames: () => (extra().length === 0 ? [initial()] : extra()),
    setFrames: setExtra,
    hint,
    setHint,
  };
}

function usePractice(sourcePosition: () => string | undefined) {
  const cues = useGameCuePort();
  const { random, initial, frames, setFrames, hint, setHint } =
    usePracticeFrames(sourcePosition);
  const current = () => present(frames().at(-1), 'current snapshot');
  const position = () => positionOf(current());
  const viewerSide = () =>
    present(SIDES[positionOf(initial()).turn], 'viewer side');
  const activeSide = () => present(SIDES[position().turn], 'active side');
  useWordTilesLexicon(() => position().lexicon);
  const canPlay = () =>
    position().ended === null && activeSide() === viewerSide();
  const hand = () => wordTilesHands.hand(current().hidden, viewerSide());
  function playProposal(before: PracticeSnapshot, proposal: string): void {
    if (before !== current()) return;
    const next = nextFrame(
      before,
      proposal,
      activeSide() === viewerSide() ? 'viewer' : 'opponent',
      cues
    );
    if (next === null) return;
    setHint(null);
    setFrames((all) => [...(all.length === 0 ? [before] : all), next]);
  }
  useStudyBotReply(
    () => (position().ended === null && !canPlay() ? current() : null),
    random,
    playProposal
  );
  return {
    current,
    position,
    viewerSide,
    hand,
    canPlay,
    changed: () => frames().length > 1,
    syncKey: () => frames().length,
    hint,
    suggest: () => {
      if (!canPlay()) return;
      const found = wordTilesCompanion.suggest(current().position, hand());
      setHint(found);
      if (found !== null) cues.play('puzzle-hint');
    },
    reset: (undo: boolean) => {
      setHint(null);
      setFrames(
        steppedBackFrames(frames(), undo, activeSide() === viewerSide())
      );
    },
    play: (proposal: string) => {
      if (canPlay()) playProposal(current(), proposal);
    },
  };
}

function studyStatus(model: ReturnType<typeof usePractice>): string {
  const pos = model.position();
  if (pos.ended !== null) {
    const scores = pos.scores;
    return t`Practice finished · Score ${scores[0] ?? 0}–${scores[1] ?? 0}`;
  }
  if (!model.canPlay()) return t`Bot is thinking…`;
  const suggestion = model.hint();
  if (suggestion !== null)
    return suggestion.steps[1] ?? suggestion.steps[0] ?? suggestion.label;
  return t`Your turn · ${pos.bag} tiles in bag`;
}

function PracticeActions(props: { model: ReturnType<typeof usePractice> }) {
  return (
    <TurnActions
      scope="practice"
      name={t`Practice controls`}
      operations={[
        {
          id: 'hint',
          intent: 'suggest-move',
          label: t`Hint`,
          testId: 'word-tiles-study-hint',
          run: props.model.suggest,
          enabled: props.model.canPlay(),
        },
        {
          id: 'undo',
          intent: 'undo',
          label: t`Undo`,
          testId: 'word-tiles-study-undo',
          run: () => props.model.reset(true),
          enabled: props.model.changed(),
        },
        {
          id: 'restart',
          intent: 'restart',
          label: t`Restart`,
          testId: 'word-tiles-study-restart',
          run: () => props.model.reset(false),
          enabled: props.model.changed(),
        },
      ]}
    />
  );
}

function PracticeStatus(props: { model: ReturnType<typeof usePractice> }) {
  return (
    <Section purpose="turn">
      <Side
        player={{
          gameId: WORD_TILES_IDS[2],
          side: props.model.viewerSide(),
        }}
      />
      <Narrative purpose="instruction">{studyStatus(props.model)}</Narrative>
    </Section>
  );
}

/** Solo practice room for Word Tiles with hints, undo, and replay study lines. */
export function WordTilesStudy(props: GameStudyProps): JSX.Element {
  const model = usePractice(
    () => props.exercises?.[0]?.position ?? props.position
  );
  return (
    <GameActivity activity="practice" startMove={1} review={props.onExit}>
      <PlaySession
        task="practice"
        status={<PracticeStatus model={model} />}
        commands={<PracticeActions model={model} />}
      >
        <Playfield source="practice">
          <WordTilesBoard
            position={model.current().position}
            lastAction={model.current().lastAction}
            orientation={model.viewerSide()}
            syncKey={model.syncKey()}
            setup={null}
            hand={model.hand()}
            interactive={model.canPlay()}
            committed={[]}
            commitment={null}
            testId="word-tiles-study-board"
            onAction={model.play}
            suggested={model.hint()?.action ?? null}
          />
        </Playfield>
      </PlaySession>
    </GameActivity>
  );
}
