import type { Contact } from '../word-tile-board/word-tile-navigation';
import styles from './tile-rack.module.css';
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
    const letter = doc.createElement('span');
    letter.className = styles['letter'] ?? '';
    letter.textContent = tile.dataset['letter'] ?? '';
    if (tile.dataset['blank'] === 'true')
      letter.setAttribute('data-blank', 'true');
    face.append(letter);
    const points = tile.dataset['points'];
    if (points !== undefined && points !== '') {
      const pts = doc.createElement('span');
      pts.className = styles['points'] ?? '';
      pts.textContent = points;
      face.append(pts);
    }
  } else
    face.append(...Array.from(tile.children, (part) => part.cloneNode(true)));
  face.popover = 'manual';
  rack.append(face);
  if (typeof face.showPopover === 'function') face.showPopover();
  tile.setAttribute('data-lifted', 'true');
  return face;
}
