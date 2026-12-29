import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'bun:test';

describe('ModalContent resize behaviour', () => {
  it('isolates layout-driven style updates from component re-renders', () => {
    const source = readFileSync(
      join(import.meta.dir, '..', 'src', 'modal-content', 'index.tsx'),
      'utf8'
    );
    expect(source).toContain('const maxWidthPx = createMemo');
    expect(source).toContain('return createMemo(() => {');
    expect(source).toContain('style={() =>');
    expect(source).toContain('modalContentStyle({');
    expect(source).not.toContain('style={modalContentStyle(');
  });
});
