import { expect } from 'bun:test';
import type { JSX } from '@solidjs/web';
import { GameBoardPreviewContext } from '../src/game-board-stage';
import { GameTile } from '../src/game-tile';
import { deck, suits } from '../src/game-tile/board-art';

export function LobbyExample(props: { children: JSX.Element }): JSX.Element {
  return (
    <GameBoardPreviewContext value={() => true}>
      {props.children}
    </GameBoardPreviewContext>
  );
}

export function expectMatchingPlayingCards(
  table: HTMLElement,
  renderBoard: (subject: () => JSX.Element) => { container: HTMLElement }
) {
  const tile = renderBoard(() => <GameTile motif="cards" />).container;
  for (const [role, color] of Object.entries(deck)) {
    expect(table.style.getPropertyValue('--deck-' + role)).toBe(color);
  }
  for (const color of [deck.felt, deck.rail, deck.paper]) {
    expect(tile.querySelector(`rect[fill="${color}"]`)).not.toBeNull();
  }
  for (const [name, suit] of Object.entries(suits)) {
    const path = table.querySelector(`button[data-suit="${name}"] path`);
    expect(path?.getAttribute('d')).toBe(suit.path);
    expect(path?.getAttribute('fill')).toBe(suit.ink);
    if (name === 'hearts' || name === 'spades') {
      const miniature = tile.querySelector(`path[d="${suit.path}"]`);
      expect(miniature?.parentElement?.getAttribute('fill')).toBe(suit.ink);
    }
  }
}
