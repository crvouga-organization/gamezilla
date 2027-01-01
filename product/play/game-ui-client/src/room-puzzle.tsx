import { createSteadyEffect } from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { Badge } from '@platform/ui-client/badge';
import { Button } from '@platform/ui-client/button';
import type { CompanionPrompt } from '@platform/ui-client/companion-voice';
import {
  ArrowLeftRightIcon,
  ArrowRightIcon,
  ListChecksIcon,
  RotateCcwIcon,
  UndoIcon,
} from '@platform/ui-client/icons';
import { MenuRow } from '@platform/ui-client/menu-row';
import { MenuSection } from '@platform/ui-client/menu-section';
import { ResponsiveSurface } from '@platform/ui-client/responsive-surface';
import { SpeakingAvatar } from '@platform/ui-client/speaking-avatar';
import { StackVertical } from '@platform/ui-client/stack';
import { P } from '@platform/ui-client/text';
import type { RoomPuzzlePack } from '@platform/ui-semantic-client/semantic-session';
import type { JSX } from '@solidjs/web';
import { createSignal, dynamicComponent, For, onSettled, Show } from 'solid-js';
import { GameBoardStage } from './game-board-stage/index';
import { BoardHelp, GameScreen } from './game-screen/index';
import { FixedGameSession } from './game-session-layout/index';

function EditorStartsAtSheetTop(): JSX.Element {
  let top: HTMLSpanElement | undefined;
  onSettled(() => {
    top?.scrollIntoView({ block: 'start' });
  });
  return <span ref={top} aria-hidden="true" />;
}

function PuzzleList(props: { pack: RoomPuzzlePack }): JSX.Element {
  const { t } = useLingui();
  const [open, setOpen] = createSignal(false);
  const [editing, setEditing] = createSignal(false);
  let requestEditorClose: (() => void) | undefined;
  const close = () => {
    requestEditorClose = undefined;
    setEditing(false);
    setOpen(false);
  };
  return (
    <>
      <Button
        title={t`Puzzles`}
        icon={ListChecksIcon}
        variant="outline"
        intent="neutral"
        onClick={() => setOpen(true)}
        dataSet={{ testid: 'room-puzzles' }}
      />
      <ResponsiveSurface
        visible={open()}
        onClose={() => (requestEditorClose ?? close)()}
        title={editing() ? t`Edit puzzle` : props.pack.title}
        size="large"
      >
        <Show
          when={editing() && props.pack.Editor}
          fallback={
            <PuzzleChoices
              pack={props.pack}
              close={close}
              edit={() => setEditing(true)}
            />
          }
        >
          {(Editor) => {
            const View = Editor();
            return (
              <>
                <EditorStartsAtSheetTop />
                <View
                  close={close}
                  registerClose={(request) => {
                    requestEditorClose = request;
                  }}
                />
              </>
            );
          }}
        </Show>
      </ResponsiveSurface>
    </>
  );
}

function RoomActions(props: { pack: RoomPuzzlePack }): JSX.Element {
  const { t } = useLingui();
  const playing = () => props.pack.seat >= 0 && !props.pack.disabled;
  return (
    <>
      <Show when={!props.pack.disabled && props.pack.vacant >= 0}>
        <Button
          title={playing() ? t`Switch mover` : t`Join`}
          icon={ArrowLeftRightIcon}
          variant={props.pack.complete && playing() ? 'outline' : 'solid'}
          intent={props.pack.complete && playing() ? 'neutral' : 'primary'}
          onClick={props.pack.take}
          dataSet={{ testid: 'room-puzzle-seat' }}
        />
      </Show>
      <Show when={playing()}>
        <Button
          title={t`Undo`}
          icon={UndoIcon}
          variant="outline"
          intent="neutral"
          disabled={!props.pack.canUndo}
          onClick={props.pack.undo}
        />
        <Button
          title={t`Restart`}
          icon={RotateCcwIcon}
          variant="outline"
          intent="neutral"
          disabled={!props.pack.canRestart}
          onClick={props.pack.restart}
        />
      </Show>
      <PuzzleList pack={props.pack} />
    </>
  );
}
type RoomStageProps = { pack: RoomPuzzlePack; gameId?: string | undefined };
type RoomMoment = {
  readonly id: number;
  readonly active: boolean;
  readonly complete: boolean;
  readonly movement: RoomPuzzlePack['activity'];
};

function roomQuery(
  now: RoomMoment,
  before: RoomMoment | undefined,
  game: string | undefined
): CompanionPrompt['query'] | undefined {
  if (!now.active) return;
  if (!before?.active || before.id !== now.id)
    return now.complete ? undefined : { concept: 'puzzleStarted', game };
  if (now.complete)
    return before.complete ? undefined : { concept: 'puzzleSolved', game };
  const moved = now.movement?.moves !== before.movement?.moves;
  return moved ? { concept: 'observing' } : undefined;
}

function useRoomPrompt(props: RoomStageProps) {
  const [prompt, setPrompt] = createSignal<CompanionPrompt>();
  let event = 0;
  const moment = (): RoomMoment => ({
    id: props.pack.selected,
    active:
      !props.pack.disabled && props.pack.seat >= 0 && props.pack.vacant >= 0,
    complete: props.pack.complete,
    movement: props.pack.activity,
  });
  createSteadyEffect(moment, (now, before) => {
    const query = roomQuery(now, before, props.gameId);
    if (query)
      setPrompt({ scope: 'room-puzzle', key: `${now.id}:${++event}`, query });
    else if (!now.active || before?.id !== now.id) setPrompt(undefined);
  });
  return prompt;
}

function RoomCompanion(props: RoomStageProps & { hint: string }): JSX.Element {
  const { t } = useLingui();
  const prompt = useRoomPrompt(props);
  return (
    <Show
      when={
        props.pack.seat >= 0 &&
        props.pack.vacant >= 0 &&
        (props.pack.complete || props.pack.activity?.blocked)
      }
    >
      <SpeakingAvatar
        prompt={prompt()}
        message={props.pack.complete ? t`Puzzle solved!` : props.hint}
        mood={
          props.pack.complete
            ? 'delighted'
            : props.pack.activity?.blocked
              ? 'kind'
              : 'calm'
        }
        numberOfLines={3}
        fixedHeight
      />
    </Show>
  );
}

/**
 * `RoomPuzzleStage` -- a puzzle pack played together in a room: the chosen
 * puzzle's board under its title and place in the pack, the companion's hint,
 * the room's status line, the next puzzle, and the room's tools (the pack's
 * puzzle list, join or switch mover, undo, restart). Choosing another puzzle
 * restarts the board for everyone.
 */
export function RoomPuzzleStage(props: RoomStageProps): JSX.Element {
  const { t } = useLingui();
  const index = () =>
    props.pack.items.findIndex((item) => item.id === props.pack.selected);
  const current = () => props.pack.items[index()];
  const Board = dynamicComponent(() => props.pack.Board);
  return (
    <GameScreen
      screenId="puzzle-pack-stage"
      boardMenu={
        <BoardHelp objective={current()?.hint ?? props.pack.description} />
      }
      title={current()?.title ?? props.pack.title}
      keepTitle
      dataSet={{ 'puzzle-screen': '' }}
      facts={
        <Badge
          intent="neutral"
          label={t`${index() + 1} of ${props.pack.items.length}`}
        />
      }
    >
      <FixedGameSession
        dataSet={{ 'puzzle-attempt': 'true' }}
        companion={
          <RoomCompanion
            pack={props.pack}
            gameId={props.gameId}
            hint={current()?.hint ?? props.pack.description}
          />
        }
        status={
          <P variant="caption" align="center" role="status">
            {props.pack.status}
          </P>
        }
        primaryAction={<RoomNext pack={props.pack} />}
        actions={<RoomActions pack={props.pack} />}
      >
        {(information) => (
          <GameBoardStage
            workspace
            information={information}
            players={<RoomPlayers pack={props.pack} />}
          >
            <Board />
          </GameBoardStage>
        )}
      </FixedGameSession>
    </GameScreen>
  );
}

function PuzzleControls(props: { pack: RoomPuzzlePack; close: () => void }) {
  return (
    <Show
      when={props.pack.seat >= 0 && !props.pack.disabled && props.pack.Controls}
    >
      {(Controls) => {
        const View = Controls();
        return <View close={props.close} />;
      }}
    </Show>
  );
}

function PuzzleChoices(props: {
  pack: RoomPuzzlePack;
  close: () => void;
  edit: () => void;
}) {
  const { t } = useLingui();
  return (
    <StackVertical gap="md">
      <P variant="caption">{t`Choosing another puzzle restarts the board for everyone.`}</P>
      <PuzzleControls pack={props.pack} close={props.close} />
      <MenuSection>
        <For each={props.pack.items}>
          {(item) => (
            <MenuRow
              title={item.title}
              selected={props.pack.selected === item.id}
              value={
                props.pack.solved.includes(item.id) ? t`Solved` : undefined
              }
              onClick={
                props.pack.seat < 0 ||
                props.pack.disabled ||
                item.id === props.pack.selected
                  ? undefined
                  : () => {
                      props.pack.select(item.id);
                      props.close();
                    }
              }
            />
          )}
        </For>
      </MenuSection>
      <Show when={props.pack.seat >= 0 && !props.pack.disabled}>
        <Show when={props.pack.Editor}>
          <Button
            title={t`Edit a copy`}
            variant="outline"
            onClick={() => props.edit()}
          />
        </Show>
        <Button
          title={t`Leave seat`}
          variant="ghost"
          onClick={() => {
            props.pack.leave();
            props.close();
          }}
        />
      </Show>
    </StackVertical>
  );
}

function RoomPlayers(props: { pack: RoomPuzzlePack }) {
  const { t } = useLingui();
  const playing = () => props.pack.seat >= 0 && !props.pack.disabled;
  const mover = () => props.pack.seat + 1;
  return (
    <P align="center" variant="label">
      {!playing()
        ? t`Watching`
        : props.pack.vacant < 0
          ? t`You · Mover ${mover()} · Partner joined`
          : t`You · Mover ${mover()}`}
    </P>
  );
}

function RoomNext(props: { pack: RoomPuzzlePack }) {
  const { t } = useLingui();
  const playing = () => props.pack.seat >= 0 && !props.pack.disabled;
  const next = () =>
    props.pack.items[
      props.pack.items.findIndex((item) => item.id === props.pack.selected) + 1
    ];
  return (
    <Show when={playing() && props.pack.complete && next()}>
      {(item) => (
        <Button
          title={t`Next puzzle`}
          icon={ArrowRightIcon}
          onClick={() => props.pack.select(item().id)}
        />
      )}
    </Show>
  );
}

const tint = 'var(--ui-color-tint)';
const light = 'var(--ui-color-on-primary)';
const gold = 'var(--ui-color-warning)';

function Streak(): JSX.Element {
  return (
    <>
      <path
        fill="var(--ui-color-destructive)"
        d="M135 9C147 33 111 46 120 66Q110 62 108 48C72 99 117 116 140 116C178 116 204 81 169 41Q171 56 161 62C168 35 149 16 135 9Z"
      />
      <path
        fill={gold}
        d="M140 58C141 77 119 81 121 98A20 18 0 0 0 161 98Q161 78 140 58Z"
      />
      <path
        fill={light}
        d="M143 86C142 96 131 98 132 107A9 8 0 0 0 150 107Q150 98 143 86Z"
      />
    </>
  );
}

function Stopwatch(): JSX.Element {
  return (
    <g stroke-linecap="round">
      <path
        d="M140 21V34M131 19H149M171 44L179 36"
        stroke={gold}
        stroke-width="9"
      />
      <circle cx="140" cy="74" r="44" fill={tint} />
      <circle
        cx="140"
        cy="73"
        r="37"
        fill="var(--ui-color-tint-active)"
        stroke={light}
        stroke-width="4"
      />
      <path d="M140 42A31 31 0 0 1 167 89L140 73Z" fill={gold} />
      <path
        d="M140 73L156 51M113 73H117M140 100V96"
        stroke={light}
        stroke-width="5"
      />
      <circle cx="140" cy="73" r="5" fill={light} />
    </g>
  );
}

function Calendar(): JSX.Element {
  return (
    <g stroke-linecap="round">
      <rect
        x="92"
        y="28"
        width="96"
        height="90"
        rx="14"
        fill="var(--ui-color-tint-active)"
      />
      <rect x="95" y="24" width="90" height="88" rx="12" fill={light} />
      <path
        d="M95 50V36Q95 24 107 24H173Q185 24 185 36V50Z"
        fill="var(--ui-color-destructive)"
      />
      <path d="M116 16V33M164 16V33" stroke={tint} stroke-width="9" />
      <path d="M116 16V29M164 16V29" stroke={light} stroke-width="5" />
      <path
        d="M140 55L148 70L165 73L153 85L155 102L140 94L125 102L127 85L115 73L132 70Z"
        fill={gold}
      />
    </g>
  );
}

const puzzleArt = { daily: Calendar, sprint: Stopwatch, survival: Streak };

function PuzzleIntroArt(props: { mode: keyof typeof puzzleArt }): JSX.Element {
  const Illustration = dynamicComponent(() => puzzleArt[props.mode]);
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 280 170"
      width="280"
      class="max-w-full"
    >
      <path
        d="M44 110V119L140 163L236 119V110"
        fill="var(--ui-color-tint-active)"
      />
      <g transform="matrix(24 11 -24 11 140 66)">
        <rect width="4" height="4" fill={tint} />
        <path
          d="M0 0h1v1H0ZM2 0h1v1H2ZM1 1h1v1H1ZM3 1h1v1H3ZM0 2h1v1H0ZM2 2h1v1H2ZM1 3h1v1H1ZM3 3h1v1H3Z"
          fill={light}
          opacity=".48"
        />
      </g>
      <ellipse
        cx="140"
        cy="117"
        rx="36"
        ry="9"
        fill="var(--ui-color-tint-active)"
        opacity=".8"
      />
      <path
        fill={gold}
        d="M76 49Q77 60 86 61Q77 62 76 73Q75 62 66 61Q75 60 76 49ZM208 33L211 40L218 43L211 46L208 53L205 46L198 43L205 40Z"
      />
      <circle cx="201" cy="77" r="4" fill={tint} />
      <circle cx="95" cy="33" r="3" fill={tint} />
      <Illustration />
    </svg>
  );
}

/** Illustrates the selected puzzle mode and displays its localized goal and guidance before play. */
export function PuzzleChallengeIntro(props: {
  mode: keyof typeof puzzleArt;
  goal: JSX.Element;
  guidance: JSX.Element;
}): JSX.Element {
  return (
    <div class="box items-center text-center gap-2">
      <PuzzleIntroArt mode={props.mode} />
      <strong class="text textTitle">{props.goal}</strong>
      <span class="text textBody">{props.guidance}</span>
    </div>
  );
}
