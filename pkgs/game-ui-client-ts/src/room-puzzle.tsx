import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Badge } from '@pkgs/ui-root-client-ts/badge';
import { Button } from '@pkgs/ui-root-client-ts/button';
import type { CompanionPrompt } from '@pkgs/ui-root-client-ts/companion-voice';
import {
  ArrowLeftRightIcon,
  ArrowRightIcon,
  ListChecksIcon,
  RotateCcwIcon,
  UndoIcon,
} from '@pkgs/ui-root-client-ts/icons';
import { MenuRow } from '@pkgs/ui-root-client-ts/menu-row';
import { MenuSection } from '@pkgs/ui-root-client-ts/menu-section';
import { ResponsiveSurface } from '@pkgs/ui-root-client-ts/responsive-surface';
import { SpeakingAvatar } from '@pkgs/ui-root-client-ts/speaking-avatar';
import { StackVertical } from '@pkgs/ui-root-client-ts/stack';
import { P } from '@pkgs/ui-root-client-ts/text';
import type { RoomPuzzlePack } from '@pkgs/ui-semantic-client-ts/semantic-session';
import type { JSX } from '@solidjs/web';
import {
  createEffect,
  createSignal,
  dynamicComponent,
  For,
  onSettled,
  Show,
} from 'solid-js';
import { GameBoardStage } from './game-board-stage/index';
import { GameScreen } from './game-screen/index';
import { FixedGameSession } from './game-session-layout/index';

function EditorStartsAtSheetTop(): JSX.Element {
  let top: HTMLSpanElement | undefined;
  onSettled(() => top?.scrollIntoView({ block: 'start' }));
  return <span ref={top} aria-hidden="true" />;
}

function PuzzleList(props: { pack: RoomPuzzlePack }): JSX.Element {
  const { t } = useLingui();
  const [open, setOpen] = createSignal(false);
  const [editing, setEditing] = createSignal(false);
  const close = () => {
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
        onClose={close}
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
                <View close={close} />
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
  createEffect(moment, (now, before) => {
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
    <Show when={props.pack.seat >= 0 && props.pack.vacant >= 0}>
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
      title={current()?.title ?? props.pack.title}
      keepTitle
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
