import { GameBoardStage } from '@pkgs/game-ui-client-ts/game-board-stage';
import { GameScreen } from '@pkgs/game-ui-client-ts/game-screen';
import { FixedGameSession } from '@pkgs/game-ui-client-ts/game-session-layout';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Badge } from '@pkgs/ui-root-client-ts/badge';
import { Button } from '@pkgs/ui-root-client-ts/button';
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
import type { JSX } from '@solidjs/web';
import { createSignal, For, Show } from 'solid-js';
import type { RoomPuzzlePack } from './puzzle-content-client';

function PuzzleList(props: { pack: RoomPuzzlePack }): JSX.Element {
  const { t } = useLingui();
  const pack = props.pack;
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
        title={editing() ? t`Edit puzzle` : pack.title}
        size="large"
      >
        <Show
          when={editing() && pack.Editor}
          fallback={
            <PuzzleChoices
              pack={pack}
              close={close}
              edit={() => setEditing(true)}
            />
          }
        >
          {(Editor) => {
            const View = Editor();
            return <View close={close} />;
          }}
        </Show>
      </ResponsiveSurface>
    </>
  );
}

function RoomActions(props: { pack: RoomPuzzlePack }): JSX.Element {
  const { t } = useLingui();
  const pack = props.pack;
  const playing = () => pack.seat >= 0 && !pack.disabled;
  return (
    <>
      <Show when={!pack.disabled && pack.vacant >= 0}>
        <Button
          title={playing() ? t`Switch mover` : t`Join`}
          icon={ArrowLeftRightIcon}
          onClick={pack.take}
          dataSet={{ testid: 'room-puzzle-seat' }}
        />
      </Show>
      <Show when={playing()}>
        <Button
          title={t`Undo`}
          icon={UndoIcon}
          variant="outline"
          intent="neutral"
          disabled={!pack.canUndo}
          onClick={pack.undo}
        />
        <Button
          title={t`Restart`}
          icon={RotateCcwIcon}
          variant="outline"
          intent="neutral"
          disabled={!pack.canRestart}
          onClick={pack.restart}
        />
      </Show>
      <PuzzleList pack={pack} />
    </>
  );
}
export function RoomPuzzleStage(props: { pack: RoomPuzzlePack }): JSX.Element {
  const { t } = useLingui();
  const pack = props.pack;
  const index = () => pack.items.findIndex((item) => item.id === pack.selected);
  const current = () => pack.items[index()];
  const Board = pack.Board;
  return (
    <GameScreen
      screenId="puzzle-pack-stage"
      title={current()?.title ?? pack.title}
      keepTitle
      facts={
        <Badge
          intent="neutral"
          label={t`${index() + 1} of ${pack.items.length}`}
        />
      }
    >
      <FixedGameSession
        dataSet={{ 'puzzle-attempt': 'true' }}
        coach={
          <Show when={pack.seat >= 0 && pack.vacant >= 0}>
            <SpeakingAvatar
              message={
                pack.complete
                  ? t`Puzzle solved!`
                  : (current()?.hint ?? pack.description)
              }
              mood={pack.complete ? 'pleased' : 'calm'}
              numberOfLines={3}
              fixedHeight
            />
          </Show>
        }
        status={
          <P variant="caption" role="status">
            {pack.status}
          </P>
        }
        primaryAction={<RoomNext pack={pack} />}
        actions={<RoomActions pack={pack} />}
      >
        {(information) => (
          <GameBoardStage
            workspace
            information={information}
            players={<RoomPlayers pack={pack} />}
          >
            <Board />
          </GameBoardStage>
        )}
      </FixedGameSession>
    </GameScreen>
  );
}

function PuzzleChoices(props: {
  pack: RoomPuzzlePack;
  close: () => void;
  edit: () => void;
}) {
  const { t } = useLingui();
  const pack = props.pack;
  return (
    <StackVertical gap="md">
      <P variant="caption">{t`Choosing another puzzle restarts the board for everyone.`}</P>
      <MenuSection>
        <For each={pack.items}>
          {(item) => (
            <MenuRow
              title={item.title}
              selected={pack.selected === item.id}
              value={pack.solved.includes(item.id) ? t`Solved` : undefined}
              onClick={
                pack.seat < 0 || pack.disabled || item.id === pack.selected
                  ? undefined
                  : () => {
                      pack.select(item.id);
                      props.close();
                    }
              }
            />
          )}
        </For>
      </MenuSection>
      <Show when={pack.seat >= 0 && !pack.disabled}>
        <Show when={pack.Editor}>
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
            pack.leave();
            props.close();
          }}
        />
      </Show>
    </StackVertical>
  );
}

function RoomPlayers(props: { pack: RoomPuzzlePack }) {
  const { t } = useLingui();
  const pack = props.pack;
  const playing = () => pack.seat >= 0 && !pack.disabled;
  const mover = () => pack.seat + 1;
  return (
    <P align="center" variant="label">
      {!playing()
        ? t`Watching`
        : pack.vacant < 0
          ? t`You · Mover ${mover()} · Partner joined`
          : t`You · Mover ${mover()}`}
    </P>
  );
}

function RoomNext(props: { pack: RoomPuzzlePack }) {
  const { t } = useLingui();
  const pack = props.pack;
  const playing = () => pack.seat >= 0 && !pack.disabled;
  const next = () =>
    pack.items[pack.items.findIndex((item) => item.id === pack.selected) + 1];
  return (
    <Show when={playing() && pack.complete && next()}>
      {(item) => (
        <Button
          title={t`Next puzzle`}
          icon={ArrowRightIcon}
          onClick={() => pack.select(item().id)}
        />
      )}
    </Show>
  );
}
