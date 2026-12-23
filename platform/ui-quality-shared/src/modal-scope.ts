import { indexNodes } from '@platform/a11y-shared/geometry-reach';
import { auditedNodes } from '@platform/a11y-shared/geometry-rules';
import type { GeometrySnapshot } from '@platform/a11y-shared/geometry-snapshot';
import type { DomElementBox, PixelBox } from './types';

const EDGE_TOLERANCE_PX = 4;

export function activeModalRect(
  snapshot: GeometrySnapshot | null
): PixelBox | null {
  if (!snapshot) return null;
  const index = indexNodes(snapshot.nodes);
  const { modal } = auditedNodes(snapshot, index);
  if (!modal) return null;
  return {
    x: modal.rect.x,
    y: modal.rect.y,
    width: modal.rect.width,
    height: modal.rect.height,
  };
}

function isInsideModal(box: PixelBox, modal: PixelBox): boolean {
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const withinCenter =
    cx >= modal.x - EDGE_TOLERANCE_PX &&
    cx <= modal.x + modal.width + EDGE_TOLERANCE_PX &&
    cy >= modal.y - EDGE_TOLERANCE_PX &&
    cy <= modal.y + modal.height + EDGE_TOLERANCE_PX;
  if (!withinCenter) return false;
  const xOverlap = Math.max(
    0,
    Math.min(box.x + box.width, modal.x + modal.width) -
      Math.max(box.x, modal.x)
  );
  const yOverlap = Math.max(
    0,
    Math.min(box.y + box.height, modal.y + modal.height) -
      Math.max(box.y, modal.y)
  );
  const boxArea = Math.max(1, box.width * box.height);
  return (xOverlap * yOverlap) / boxArea >= 0.5;
}

export function scopeElementsToActiveModal(
  elements: readonly DomElementBox[],
  snapshot: GeometrySnapshot | null
): readonly DomElementBox[] {
  const modal = activeModalRect(snapshot);
  if (!modal) return elements;
  return elements.filter((el) => isInsideModal(el, modal));
}
