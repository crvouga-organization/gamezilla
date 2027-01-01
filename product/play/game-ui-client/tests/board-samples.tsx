import { expect } from 'bun:test';
import type { JSX } from '@solidjs/web';
import { dynamicComponent } from 'solid-js';
import { GameBoardPreviewContext } from '../src/game-board-stage';
import type { GameTileMotif, GameTileSize } from '../src/game-tile';
import { deck, suits } from '../src/game-tile/board-art';
import { CourtArtwork, Letters, TrailIcon } from './arcade-diagrams';
import { Cards, Checkered, DiscsIcon, Fleet, Paths } from './board-diagrams';

const artwork = {
  checkered: Checkered,
  discs: DiscsIcon,
  fleet: Fleet,
  cards: Cards,
  letters: Letters,
  paths: Paths,
  court: CourtArtwork,
  trails: TrailIcon,
} satisfies Partial<Record<GameTileMotif, () => JSX.Element>>;

export function BoardSample(props: {
  readonly motif: keyof typeof artwork;
  readonly size?: GameTileSize;
}): JSX.Element {
  const Draw = dynamicComponent(() => artwork[props.motif]);
  return (
    <span
      data-board-sample=""
      data-motif={props.motif}
      data-size={props.size ?? 'md'}
      aria-hidden="true"
    >
      <svg viewBox="0 0 40 40" aria-hidden="true">
        <Draw />
      </svg>
    </span>
  );
}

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
  const tile = renderBoard(() => <BoardSample motif="cards" />).container;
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
