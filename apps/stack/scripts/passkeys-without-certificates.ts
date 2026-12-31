export const CERTIFICATE_CHECKS =
  /\/@simplewebauthn\/server\/esm\/(?:helpers\/(?:convertX509PublicKeyToCOSE|getCertificateInfo|isCertRevoked|mapX509SignatureAlgToCOSEAlg|validateCertificatePath|validateExtFIDOGenCEAAGUID)|registration\/verifications\/(?:tpm\/verifyAttestationTPM|verifyAttestation(?:AndroidKey|AndroidSafetyNet|Apple|FIDOU2F)))\.js$/;
const EXPORTED = /^export (?:async )?function (\w+)\(/gm;

export function refusingCertificates(source: string): string {
  const names = [...source.matchAll(EXPORTED)].map(([, name]) => name);
  if (names.length === 0)
    throw new Error('expected a passkey certificate check to replace');
  return names
    .map(
      (name) =>
        `export function ${name}() { throw new Error('This build trusts no passkey certificates'); }\n`
    )
    .join('');
}
