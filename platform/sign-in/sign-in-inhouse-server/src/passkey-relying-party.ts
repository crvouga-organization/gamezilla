import { assert } from '@platform/assert-shared/singleton';

export type PasskeyRelyingParty = {
  readonly rpId: string;
  readonly rpName: string;
  readonly origin: string;
};

const NUMERIC_HOST = /^(?:\d+\.){3}\d+$|^\[.*\]$/;

export function passkeyRelyingParty(
  rpName: string,
  webOrigin: string | undefined
): PasskeyRelyingParty | undefined {
  assert.nonEmptyString(rpName, 'a passkey needs a name to be kept under');
  if (webOrigin === undefined || !URL.canParse(webOrigin)) return undefined;
  const { protocol, hostname, origin } = new URL(webOrigin);
  if (NUMERIC_HOST.test(hostname)) return undefined;
  if (protocol !== 'https:' && hostname !== 'localhost') return undefined;
  return { rpId: hostname, rpName, origin };
}
