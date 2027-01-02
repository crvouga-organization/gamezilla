import { expect, test } from 'bun:test';
import { APP } from '@product/app-shell-shared/app-subs';
import { isToldToNobody } from '../src/news';

const ANYBODY = 'user-anybody';

test('only what no screen shows stays with the server', () => {
  const kept = Object.keys(APP.topicMap).filter((table) =>
    isToldToNobody(table, {}, ANYBODY)
  );
  expect(kept.toSorted()).toEqual([
    'billing_account_closures',
    'billing_payment_evidence',
    'chess_multiplayer_commands',
    'chess_multiplayer_device_control',
    'chess_multiplayer_hidden',
    'chess_multiplayer_reports',
    'chess_multiplayer_thinking_times',
    'notifications_push_devices',
    'permissions_rule_changes',
    'profile_legal_preservations',
  ]);
});
