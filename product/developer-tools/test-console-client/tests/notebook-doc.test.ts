import { describe, expect, test } from 'bun:test';

import {
  addCellAfter,
  createEmptyNotebook,
  decodeNotebookDoc,
  encodeNotebookDoc,
  moveCell,
  removeCell,
  setCellSql,
  toggleLive,
  writeInLastCell,
} from '@product/test-console-client/notebook-doc';

describe('notebook-doc', () => {
  test('create encode decode roundtrip', () => {
    const doc = createEmptyNotebook({
      nodeId: 'alice',
      cellId: 'c1',
      starterSql: 'SELECT 1;',
    });
    const raw = encodeNotebookDoc(doc);
    expect(decodeNotebookDoc(raw, 'alice')).toEqual(doc);
    expect(decodeNotebookDoc(raw, 'bob')).toBeNull();
  });

  test('cell mutators', () => {
    let doc = createEmptyNotebook({
      nodeId: 'server',
      cellId: 'a',
      starterSql: 'A',
    });
    doc = addCellAfter({
      doc,
      afterId: 'a',
      cell: { id: 'b', sql: 'B', live: false },
    });
    expect(doc.cells.map((c) => c.id)).toEqual(['a', 'b']);
    doc = setCellSql(doc, 'b', 'BB');
    expect(doc.cells[1]?.sql).toBe('BB');
    doc = toggleLive(doc, 'b');
    expect(doc.cells[1]?.live).toBe(true);
    doc = moveCell(doc, 'b', -1);
    expect(doc.cells.map((c) => c.id)).toEqual(['b', 'a']);
    doc = removeCell(doc, 'a');
    expect(doc.cells.map((c) => c.id)).toEqual(['b']);
    expect(removeCell(doc, 'b')).toEqual(doc);
  });

  test('rejects bad payload', () => {
    expect(decodeNotebookDoc('{', 'x')).toBeNull();
    expect(
      decodeNotebookDoc('{"version":2,"nodeId":"x","cells":[]}', 'x')
    ).toBeNull();
  });
});

describe('a name chosen from the list of tables', () => {
  test.each([
    { sql: 'SELECT', shown: 'SELECT id' },
    { sql: '', shown: 'id' },
  ])('goes to the end of "$sql" when no cell has a caret', ({ sql, shown }) => {
    const doc = createEmptyNotebook({
      nodeId: 'server',
      cellId: 'a',
      starterSql: sql,
    });
    const written = writeInLastCell({ doc, text: 'id', newId: 'b' });
    expect(written.cells).toEqual([{ id: 'a', sql: shown, live: false }]);
  });

  test('opens a cell in a notebook without any', () => {
    const empty = { version: 1, nodeId: 'server', cells: [] } as const;
    expect(
      writeInLastCell({ doc: empty, text: 'id', newId: 'b' }).cells
    ).toEqual([{ id: 'b', sql: 'id', live: false }]);
  });
});
