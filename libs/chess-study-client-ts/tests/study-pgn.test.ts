import { expect, test } from 'bun:test';
import { PRODUCT_NAME } from '@libs/product-identity-shared-ts/product-identity';
import { exportStudy, importPgn } from '../src/study-pgn';

const legacy = `[${PRODUCT_NAME.replaceAll(/\s+/g, '')}Line1 "Centre"]`;

test('a legacy line name survives export and unrelated PGN tags are ignored', () => {
  const lines = importPgn(`${legacy}\n[MainLine1 "Unrelated"]\n1.e4 *`);
  expect(lines?.[0]?.lineName).toBe('Centre');
  expect(exportStudy(lines ?? [], 'include')).toContain(
    '[StudyLine1 "Centre"]'
  );
});

test('legacy and current tags cannot name the same line twice', () => {
  expect(importPgn(`${legacy}\n[StudyLine1 "Other"]\n1.e4 *`)).toBeNull();
});
