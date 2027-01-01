import { expect, test } from 'bun:test';
import {
  STANDALONE_CONTROL_CLIENT_ID_KEY,
  STANDALONE_CONTROL_TOKEN_KEY,
  standaloneControlKey,
} from '../src/standalone-control-keys';

test('standalone control reads the original owner and proof keys after upgrade', async () => {
  expect<string>(await standaloneControlKey('test-owner')).toBe(
    'chess.multiplayer.u6ac7d958de501c93a3300a8551c85a0f.uadf2637b60d8d7da425459137862fdcb/standalone-control'
  );
  expect<string>(STANDALONE_CONTROL_CLIENT_ID_KEY).toBe(
    'chess.multiplayer/client-id'
  );
  expect<string>(STANDALONE_CONTROL_TOKEN_KEY).toBe('chess.multiplayer/token');
});
