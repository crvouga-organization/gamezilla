import { useGamePresentation } from '@pkgs/turn-game-client-ts/turn-games-context';
import type { JSX } from '@solidjs/web';
import { dynamicComponent } from 'solid-js';
import type { GameSessionScreenModel } from './use-game-session-screen';

/**
 * The game's own setup board for the person's private setup, the frame's
 * `setupBoard` slot. What they arrange never leaves their device until
 * they become ready, and then only the room and they hold it; it locks
 * while they are ready or offline.
 */
export function GameSessionSetupBoard(props: {
  model: GameSessionScreenModel;
}): JSX.Element {
  const presentation = useGamePresentation();
  const setup = () => props.model.privateSetup;
  const preview = () =>
    props.model.current() === null || props.model.startingFromEntry()
      ? setup().preview()
      : null;
  const side = () => props.model.mySide();
  const locked = (): boolean => {
    if (preview()) return props.model.startingFromEntry();
    const mine = side();
    const ready =
      mine !== null && (props.model.current()?.ready.includes(mine) ?? false);
    return ready || !props.model.connected();
  };
  const SetupBoard = dynamicComponent(() => {
    const game = props.model.current();
    return presentation(game?.fen ?? props.model.initialPosition()).SetupBoard;
  });
  return (
    <SetupBoard
      setup={preview()?.draft() ?? setup().draft()}
      position={props.model.current()?.fen ?? props.model.initialPosition()}
      side={side() ?? 'white'}
      locked={locked()}
      onChange={(next: string) => (preview() ?? setup()).arrange(next)}
      testId="game-session-setup"
    />
  );
}
