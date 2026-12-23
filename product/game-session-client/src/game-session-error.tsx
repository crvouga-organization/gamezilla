import { t } from '@lingui/core/macro';
import { useGamePresentation } from '@platform/turn-game-client/turn-games-context';

function agreementMessages() {
  return {
    'takeback pending': t`Finish the takeback request or play on before offering a draw.`,
    'takeback unavailable': t`This takeback is no longer available. Check the latest move.`,
    'tournament seats are fixed': t`This pairing has assigned seats. Each player must keep their place.`,
    'invite the assigned player': t`Invite the player assigned to this tournament seat.`,
    'seat reserved for a tournament player': t`Only the assigned player can take this tournament seat.`,
    'tournament rules are fixed': t`The tournament sets the rules for this game.`,
    'tournament time control is fixed': t`The tournament sets the clock for this game.`,
    'pairing unavailable': t`This pairing is no longer available. Check the current tournament round.`,
    'tournament options unavailable': t`This tournament’s settings are unavailable for the selected game.`,
    'check the tournament pairing and competitive settings': t`Check the assigned players and competitive game mode before starting this pairing.`,
  };
}

function rematchMessages() {
  return {
    'no finished game': t`Finish a game before asking for a rematch.`,
    'rematch declined': t`A player declined the rematch. Only they can offer it again.`,
    'rematch unavailable': t`This rematch is no longer available. Start a new game instead.`,
    'a player left the space': t`A player left the space, so not everyone can play again.`,
    'only the host creates a Game Session': t`Only the person hosting the space can start a new game.`,
  };
}

function setupMessages() {
  return {
    'every side chooses first': t`Every side makes its secret choice before play goes on.`,
    'every side chooses a setup first': t`Every player chooses a setup before play begins.`,
    'your setup is already chosen': t`Your setup is already locked in.`,
    'the setup is not complete': t`Finish placing your setup first.`,
    'the game has no setup': t`This game does not use a private setup.`,
    'already chosen': t`Your secret choice is already made for this round.`,
    'nothing to choose now': t`There is no secret choice to make now.`,
    'a stand-in plays your side': t`A stand-in bot is playing your side. Take back your side to play.`,
    'no stand-in plays your side': t`You are already playing your own side.`,
  };
}

function errorText(reason: string): string {
  if (reason.startsWith('already chosen: ')) {
    const cell = reason.slice('already chosen: '.length);
    return t`You already chose square ${cell}.`;
  }
  const messages: Readonly<Record<string, string>> = {
    'choose Play Bots to play against a bot': t`Choose Play against bots to play against a bot.`,
    'choose Play Friend to play with another person': t`Choose Play with friends to play with another person.`,
    'connection needed': t`Reconnect before changing or playing the game.`,
    'only the creator': t`Only the creator can make this choice.`,
    'not in the space': t`This game is available to people in its space.`,
    'choices changed': t`The game choices changed. Review them and try again.`,
    ...agreementMessages(),
    'board changed': t`The board changed. Review the current turn.`,
    'no such move': t`Choose a position from the moves actually played.`,
    'one side per person': t`A person can have only one side.`,
    'every side needs a participant': t`Fill every place before starting.`,
    'draw agreement needs every participant to be a person': t`A draw needs every participant to be a person.`,
    'both sides need participants': t`Fill every place before starting.`,
    'every person must be ready': t`Every person must be ready before starting.`,
    'already started': t`Game choices are fixed after the start.`,
    finished: t`This game is finished.`,
    cancelled: t`This game is cancelled.`,
    'invalid time choice': t`Choose whole minutes from 1 to 180 and whole added seconds from 0 to 60.`,
    'difficulty not offered': t`Choose a bot difficulty offered by this game.`,
    'not a Quoridor player': t`You are watching this Quoridor game. Only players can move.`,
    'Quoridor turn: South': t`It is South's turn.`,
    'Quoridor turn: North': t`It is North's turn.`,
    'Quoridor turn: West': t`It is West's turn.`,
    'Quoridor turn: East': t`It is East's turn.`,
    'move is illegal': t`That move is not legal in this position.`,
    'only the participant to move may play': t`Only the participant whose turn it is can move.`,
    'not your invitation': t`That invitation is no longer yours to accept or decline.`,
    'not an open place': t`That side is no longer open.`,
    'not your side': t`You do not control that side.`,
    'release the seat first': t`Open that seat before adding a player on this device.`,
    'replace the player on this device before inviting another person': t`Choose either a shared board or separate devices for everyone at the table.`,
    'this game does not offer two players on one device': t`This mode requires separate devices.`,
    'not a participant': t`Only a participant can make this choice.`,
    'not the other participant': t`Only another participant can answer a draw offer.`,
    'not started': t`Start the game before playing.`,
    'finish or cancel first': t`Finish or cancel this game before creating another.`,
    'person not in the space': t`Invite a person who is in this space.`,
    'draw agreement needs two people': t`Draw agreement is available between two people.`,
    'side not available': t`That side is not available to you.`,
    'cannot be invited': t`This person cannot be invited.`,
    'resign instead': t`Every participant has moved. Resign instead of cancelling.`,
    'offer again after moving': t`You may offer a draw again after your next move.`,
    'may still return': t`The other participant may still return. Wait before claiming the win.`,
    'no invitation': t`There is no invitation for that side.`,
    ...rematchMessages(),
    ...setupMessages(),
  };
  return messages[reason] ?? t`The choice could not be confirmed. Try again.`;
}

export function useRefusalText(): (
  reason: string,
  position?: string | undefined
) => string {
  const presentation = useGamePresentation();
  return (reason, position) => {
    if (reason === '') return '';
    const own =
      position === undefined || position === ''
        ? undefined
        : presentation(position).refusalDescription?.(reason);
    return own ?? errorText(reason);
  };
}
