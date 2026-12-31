import { describe, expect, test } from 'bun:test';
import type { BoardShape } from '@product/chess-board-core-shared/board-shapes';
import {
  brushFromModifiers,
  toggleShape,
} from '@product/chess-board-core-shared/board-shapes';

describe('brushFromModifiers', () => {
  test('uses the primary brush until a modifier is pressed', () => {
    expect(brushFromModifiers({})).toBe('primary');
    expect(brushFromModifiers({ shiftKey: true })).toBe('danger');
    expect(brushFromModifiers({ altKey: true })).toBe('secondary');
    expect(brushFromModifiers({ ctrlKey: true })).toBe('alt');
    expect(brushFromModifiers({ metaKey: true })).toBe('alt');
  });

  test('Control and Command take priority over Alt, followed by Shift', () => {
    const keys = { shiftKey: true, altKey: true };
    expect(brushFromModifiers(keys)).toBe('secondary');
    expect(brushFromModifiers({ ...keys, ctrlKey: true })).toBe('alt');
    expect(brushFromModifiers({ ...keys, metaKey: true })).toBe('alt');
  });
});

describe('toggleShape', () => {
  test('adds, replaces color, then removes on same color', () => {
    let shapes: BoardShape[] = [];
    const arrow: BoardShape = {
      kind: 'arrow',
      from: 'e2',
      to: 'e4',
      color: 'primary',
    };
    shapes = toggleShape(shapes, arrow);
    expect(shapes).toHaveLength(1);

    shapes = toggleShape(shapes, { ...arrow, color: 'danger' });
    expect(shapes).toHaveLength(1);
    expect(shapes[0]?.color).toBe('danger');

    shapes = toggleShape(shapes, { ...arrow, color: 'danger' });
    expect(shapes).toHaveLength(0);
  });

  test('circles toggle independently of arrows', () => {
    let shapes: BoardShape[] = [];
    shapes = toggleShape(shapes, {
      kind: 'circle',
      square: 'e4',
      color: 'secondary',
    });
    shapes = toggleShape(shapes, {
      kind: 'arrow',
      from: 'e2',
      to: 'e4',
      color: 'primary',
    });
    expect(shapes).toHaveLength(2);
    shapes = toggleShape(shapes, {
      kind: 'circle',
      square: 'e4',
      color: 'secondary',
    });
    expect(shapes).toHaveLength(1);
    expect(shapes[0]?.kind).toBe('arrow');
  });

  test('knight flag is part of arrow identity', () => {
    let shapes: BoardShape[] = [];
    const base: BoardShape = {
      kind: 'arrow',
      from: 'b1',
      to: 'c3',
      color: 'primary',
    };
    shapes = toggleShape(shapes, base);
    shapes = toggleShape(shapes, { ...base, knight: true });
    expect(shapes).toHaveLength(2);
  });
});
