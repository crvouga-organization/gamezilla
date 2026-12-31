import type {
  PasskeyAssertion,
  PasskeyAttestation,
} from '@platform/sign-in-inhouse-shared/passkey-ceremony';
import {
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import {
  decodeAttestationObject,
  decodeClientDataJSON,
  isoBase64URL,
} from '@simplewebauthn/server/helpers';
import { PASSKEY_ALGORITHMS } from './passkey-options';
import type { PasskeyRelyingParty } from './passkey-relying-party';
import type { NewPasskey, Passkey } from './passkey-repository';

async function unlessRefused<T>(verify: () => Promise<T>): Promise<T | null> {
  try {
    return await verify();
  } catch {
    return null;
  }
}

function carriesNoCertificate(attestationObject: string): boolean {
  const decoded = decodeAttestationObject(
    isoBase64URL.toBuffer(attestationObject)
  );
  const format = decoded.get('fmt');
  if (format === 'none') return true;
  return format === 'packed' && decoded.get('attStmt').get('x5c') === undefined;
}

function madeInAFrame(clientDataJSON: string): boolean {
  return decodeClientDataJSON(clientDataJSON).crossOrigin === true;
}

export function challengeIn(clientDataJSON: string): string | null {
  try {
    const { challenge }: { challenge: unknown } =
      decodeClientDataJSON(clientDataJSON);
    return typeof challenge === 'string' && challenge.length > 0
      ? challenge
      : null;
  } catch {
    return null;
  }
}

export async function verifyAttestation(args: {
  readonly party: PasskeyRelyingParty;
  readonly challenge: string;
  readonly attestation: PasskeyAttestation;
}): Promise<NewPasskey | null> {
  const { party, attestation } = args;
  return await unlessRefused(async () => {
    if (madeInAFrame(attestation.clientDataJSON)) return null;
    if (!carriesNoCertificate(attestation.attestationObject)) return null;
    const { registrationInfo } = await verifyRegistrationResponse({
      response: {
        id: attestation.id,
        rawId: attestation.id,
        type: 'public-key',
        response: {
          clientDataJSON: attestation.clientDataJSON,
          attestationObject: attestation.attestationObject,
        },
        clientExtensionResults: {},
      },
      expectedChallenge: args.challenge,
      expectedOrigin: party.origin,
      expectedRPID: party.rpId,
      requireUserVerification: true,
      supportedAlgorithmIDs: [...PASSKEY_ALGORITHMS],
    });
    if (registrationInfo?.credential.id !== attestation.id) return null;
    const { credential } = registrationInfo;
    return {
      credentialId: credential.id,
      publicKey: isoBase64URL.fromBuffer(credential.publicKey),
      signCount: credential.counter,
      transports: attestation.transports,
    };
  });
}

export async function verifyAssertion(args: {
  readonly party: PasskeyRelyingParty;
  readonly challenge: string;
  readonly assertion: PasskeyAssertion;
  readonly passkey: Passkey;
}): Promise<{ readonly signCount: number } | null> {
  const { party, assertion, passkey } = args;
  if (assertion.id !== passkey.credentialId) return null;
  return await unlessRefused(async () => {
    if (madeInAFrame(assertion.clientDataJSON)) return null;
    const { verified, authenticationInfo } = await verifyAuthenticationResponse(
      {
        response: {
          id: assertion.id,
          rawId: assertion.id,
          type: 'public-key',
          response: {
            clientDataJSON: assertion.clientDataJSON,
            authenticatorData: assertion.authenticatorData,
            signature: assertion.signature,
          },
          clientExtensionResults: {},
        },
        expectedChallenge: args.challenge,
        expectedOrigin: party.origin,
        expectedRPID: party.rpId,
        requireUserVerification: true,
        credential: {
          id: passkey.credentialId,
          publicKey: isoBase64URL.toBuffer(passkey.publicKey),
          counter: passkey.signCount,
        },
      }
    );
    return verified ? { signCount: authenticationInfo.newCounter } : null;
  });
}
