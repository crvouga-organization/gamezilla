import {
  asKeyword,
  joinKeywordSegments,
  type Keyword,
} from '@platform/keyword-shared/keyword';
import { hashControlToken } from './multiplayer-device-control';

const storageNamespace = 'chess.multiplayer';
export const STANDALONE_CONTROL_CLIENT_ID_KEY = asKeyword(
  `${storageNamespace}/client-id`
);
export const STANDALONE_CONTROL_TOKEN_KEY = asKeyword(
  `${storageNamespace}/token`
);

export async function standaloneControlKey(ownerId: string): Promise<Keyword> {
  const digest = await hashControlToken(ownerId);
  return asKeyword(
    `${storageNamespace}.${joinKeywordSegments(
      `u${digest.slice(0, 32)}`,
      `u${digest.slice(32)}`
    )}/standalone-control`
  );
}
