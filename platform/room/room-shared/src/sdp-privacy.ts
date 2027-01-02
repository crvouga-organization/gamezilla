import { assert } from '@platform/assert-shared/singleton';
import {
  MAX_DIRECT_PLAY_CANDIDATE_BYTES,
  MAX_DIRECT_PLAY_SDP_BYTES,
} from './direct-play-phase';
import type { EffectiveIcePolicy } from './room-mode';

export type SanitizeResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly reason: string };

const ALLOWED_SDP_ATTRIBUTE_PREFIXES = [
  'a=group:',
  'a=msid-semantic:',
  'a=ice-ufrag:',
  'a=ice-pwd:',
  'a=ice-options:',
  'a=fingerprint:',
  'a=setup:',
  'a=mid:',
  'a=sctp-port:',
  'a=max-message-size:',
  'a=end-of-candidates',
  'a=sendrecv',
  'a=recvonly',
  'a=sendonly',
  'a=inactive',
] as const;

function stripCandidateRaddrRport(tokens: readonly string[]): string[] {
  const out: string[] = [];
  let skipNext = false;
  for (const token of tokens) {
    if (skipNext) {
      skipNext = false;
      continue;
    }
    if (token === 'raddr' || token === 'rport') {
      skipNext = true;
      continue;
    }
    out.push(token);
  }
  return out;
}

function candidateTypeOf(tokens: readonly string[]): string | null {
  const idx = tokens.indexOf('typ');
  if (idx === -1 || idx + 1 >= tokens.length) return null;
  return tokens[idx + 1] ?? null;
}

function isAllowedTurnAddress(
  address: string | null,
  allowedTurnHosts: readonly string[] | undefined
): boolean {
  if (allowedTurnHosts === undefined || allowedTurnHosts.length === 0) {
    return true;
  }
  return address !== null && allowedTurnHosts.includes(address);
}

function validateCandidateTokens(
  tokens: readonly string[],
  policy: 'all' | 'relay',
  allowedTurnHosts: readonly string[] | undefined
): string | null {
  if (tokens.length < 8) return 'malformed ice candidate field count';
  const typ = candidateTypeOf(tokens);
  if (typ === null) return 'ice candidate missing typ attribute';
  if (policy !== 'relay') return null;
  if (typ !== 'relay') {
    return `non-relay ice candidate (${typ}) blocked under relay policy`;
  }
  if (!isAllowedTurnAddress(tokens[4] ?? null, allowedTurnHosts)) {
    return 'relay candidate host is outside allowed TURN host list';
  }
  return null;
}

export function sanitizeIceCandidateForPolicy(
  rawCandidate: string,
  policy: EffectiveIcePolicy,
  allowedTurnHosts?: readonly string[]
): SanitizeResult<string> {
  assert.ok(
    typeof rawCandidate === 'string',
    'sanitizeIceCandidateForPolicy requires a string candidate'
  );
  if (policy === 'none') {
    return {
      ok: false,
      reason: 'ice candidates disallowed under server policy',
    };
  }
  if (rawCandidate.length > MAX_DIRECT_PLAY_CANDIDATE_BYTES) {
    return { ok: false, reason: 'ice candidate exceeds byte budget' };
  }
  const trimmed = rawCandidate.trim();
  if (trimmed === '') return { ok: true, value: '' };
  const withoutPrefix = trimmed.startsWith('a=') ? trimmed.slice(2) : trimmed;
  if (!withoutPrefix.startsWith('candidate:')) {
    return { ok: false, reason: 'malformed ice candidate prefix' };
  }
  const tokens = withoutPrefix.split(/\s+/);
  const error = validateCandidateTokens(tokens, policy, allowedTurnHosts);
  if (error !== null) return { ok: false, reason: error };
  return { ok: true, value: stripCandidateRaddrRport(tokens).join(' ') };
}

function sanitizeOriginLine(line: string): string | null {
  const parts = line.slice(2).trim().split(/\s+/);
  if (parts.length < 6) return null;
  const [user, sessId, sessVer] = parts;
  if (!user || !sessId || !sessVer) return null;
  return `o=${user} ${sessId} ${sessVer} IN IP4 0.0.0.0`;
}

type SdpScanState = {
  readonly kept: string[];
  hasVersion: boolean;
  hasDataChannelMedia: boolean;
};

function sanitizeCandidateLine(
  line: string,
  policy: EffectiveIcePolicy,
  allowedTurnHosts: readonly string[] | undefined
): string | null {
  const sanitized = sanitizeIceCandidateForPolicy(
    line.slice(2),
    policy,
    allowedTurnHosts
  );
  return sanitized.ok && sanitized.value.length > 0
    ? `a=${sanitized.value}`
    : null;
}

function processSdpHeaderLine(
  line: string,
  state: SdpScanState
): 'handled' | 'unhandled' | string {
  if (line === 'v=0') {
    state.hasVersion = true;
    state.kept.push(line);
    return 'handled';
  }
  if (line.startsWith('o=')) {
    const origin = sanitizeOriginLine(line);
    if (origin === null) return 'malformed sdp origin line';
    state.kept.push(origin);
    return 'handled';
  }
  if (line.startsWith('s=') || line.startsWith('t=')) {
    state.kept.push(line);
    return 'handled';
  }
  if (line.startsWith('c=')) {
    state.kept.push('c=IN IP4 0.0.0.0');
    return 'handled';
  }
  if (line.startsWith('m=application ')) {
    state.hasDataChannelMedia = true;
    state.kept.push(line);
    return 'handled';
  }
  return 'unhandled';
}

function processSdpLine(
  line: string,
  state: SdpScanState,
  policy: EffectiveIcePolicy,
  allowedTurnHosts: readonly string[] | undefined
): string | null {
  const header = processSdpHeaderLine(line, state);
  if (header === 'handled') return null;
  if (header !== 'unhandled') return header;
  if (line.startsWith('a=rtcp:')) return null;
  if (line.startsWith('a=candidate:')) {
    const keptCandidate = sanitizeCandidateLine(line, policy, allowedTurnHosts);
    if (keptCandidate !== null) state.kept.push(keptCandidate);
    return null;
  }
  if (
    ALLOWED_SDP_ATTRIBUTE_PREFIXES.some((prefix) => line.startsWith(prefix))
  ) {
    state.kept.push(line);
  }
  return null;
}

export function sanitizeSdpForPolicy(
  rawSdp: string,
  policy: EffectiveIcePolicy,
  allowedTurnHosts?: readonly string[]
): SanitizeResult<string> {
  assert.ok(
    typeof rawSdp === 'string',
    'sanitizeSdpForPolicy requires a string SDP'
  );
  if (policy === 'none') {
    return { ok: false, reason: 'sdp disallowed under server policy' };
  }
  if (rawSdp.length === 0 || rawSdp.length > MAX_DIRECT_PLAY_SDP_BYTES) {
    return { ok: false, reason: 'sdp size out of bounds' };
  }
  const state: SdpScanState = {
    kept: [],
    hasVersion: false,
    hasDataChannelMedia: false,
  };
  for (const rawLine of rawSdp.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.length === 0) continue;
    const error = processSdpLine(line, state, policy, allowedTurnHosts);
    if (error !== null) return { ok: false, reason: error };
  }
  if (!state.hasVersion || !state.hasDataChannelMedia) {
    return {
      ok: false,
      reason: 'sdp missing required v=0 or m=application data channel section',
    };
  }
  return { ok: true, value: `${state.kept.join('\r\n')}\r\n` };
}
