import type { UiCuePort } from '@platform/ui-client/theme-context';
import styles from '../tile-rack/tile-rack.module.css';
import type { WordTileBoardProps } from './index';
import type { Contact } from './word-tile-navigation';

export type BoardInput = {
  board: WordTileBoardProps;
  cue: UiCuePort;
};

function destination(board: HTMLElement, rack: HTMLElement, p: Contact) {
  const hit = board.ownerDocument.elementFromPoint(p.x, p.y);
  if (rack.contains(hit)) return rack;
  const square = hit?.closest<HTMLElement>(
    '[data-cell][data-state="empty"][aria-disabled="false"]'
  );
  return square && board.contains(square) ? square : undefined;
}

export function startTileMove(
  board: HTMLElement,
  event: PointerEvent,
  input: BoardInput
) {
  const tile =
    event.target instanceof Element
      ? event.target.closest<HTMLElement>(
          '[data-cell][data-state="tentative"][aria-disabled="false"]'
        )
      : null;
  const source = tile?.dataset['cell'];
  const id = input.board.dropBoardId;
  if (!tile || !source || !id || !input.board.onMoveTile) return undefined;
  const rack = Array.from(
    board.ownerDocument.querySelectorAll<HTMLElement>('[data-return-rack]')
  ).find((el) => el.dataset['returnRack'] === id);
  if (!rack) return undefined;
  const face = createRackFace(board.ownerDocument, rack, tile);
  let target: HTMLElement | undefined;
  const clear = () => {
    target?.removeAttribute('data-drop-target');
    tile.removeAttribute('data-lifted');
    rack.removeAttribute('data-returning');
    face.remove();
  };
  return {
    move(p: Contact) {
      const next = destination(board, rack, p);
      face.follow(p);
      if (next === target) return;
      target?.removeAttribute('data-drop-target');
      next?.setAttribute('data-drop-target', 'true');
      rack.toggleAttribute('data-returning', next === rack);
      target = next;
    },
    release(p: Contact) {
      clear();
      const hit = destination(board, rack, p);
      if (
        !hit ||
        !tile.isConnected ||
        !rack.isConnected ||
        rack.dataset['returnRack'] !== id ||
        tile.dataset['state'] !== 'tentative' ||
        tile.getAttribute('aria-disabled') !== 'false'
      )
        return;
      input.cue(hit === rack ? 'cancel' : 'pick');
      input.board.onMoveTile?.(source, hit.dataset['cell'] ?? null);
    },
    cancel: clear,
  };
}

export function createRackFace(
  doc: Document,
  rack: HTMLElement,
  tile: HTMLElement
) {
  let face: HTMLElement | undefined;
  return {
    follow(p: Contact): void {
      face ??= mountRackFace(doc, rack, tile);
      face.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -100%)`;
    },
    remove(): void {
      face?.remove();
    },
  };
}

function mountRackFace(
  doc: Document,
  rack: HTMLElement,
  tile: HTMLElement
): HTMLElement {
  const face = doc.createElement('span');
  face.className = styles['floating'] ?? '';
  face.setAttribute('aria-hidden', 'true');
  if (tile.hasAttribute('data-cell')) {
    face.textContent = tile.dataset['letter'] ?? '';
  } else
    face.append(...Array.from(tile.children, (part) => part.cloneNode(true)));
  face.popover = 'manual';
  rack.append(face);
  face.showPopover();
  tile.setAttribute('data-lifted', 'true');
  return face;
}
