import { expect, test } from 'bun:test';
import { historyPublicLog } from '@libs/game-session-client-ts/history-public-log';

const moves = [
  { before: 'A', after: 'B', label: '1', action: 'move 1' },
  { before: 'B', after: 'C', label: '2', action: 'move 2' },
];
test('matched replays require public actions and a matching final position', () => {
  const record = { moves, matched: true, position: 'C' };
  expect(historyPublicLog(record)?.actions).toEqual(['move 1', 'move 2']);
  expect(historyPublicLog({ ...record, position: 'A' })).toBeNull();
  expect(
    historyPublicLog({
      ...record,
      moves: [{ label: '1', before: 'A', after: 'C' }],
    })
  ).toBeNull();
  expect(
    historyPublicLog({ ...record, matched: false })?.actions
  ).toBeUndefined();
});
