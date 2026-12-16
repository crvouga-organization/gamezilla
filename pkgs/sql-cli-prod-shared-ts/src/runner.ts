import { importPrivateKey, open, seal, type WebCrypto } from './envelope';
import {
  type ProdSqlRequest,
  type ProdSqlResult,
  parseProdSqlRequest,
} from './protocol';
import { type ReadOnlySession, runReadOnly } from './read-only-run';

export type OpenedSession = {
  readonly session: ReadOnlySession;
  readonly close: () => Promise<void>;
};

export type RunnerInput = {
  readonly webCrypto: WebCrypto;
  readonly runnerPrivateKey: string;
  readonly sealedRequest: string;
  readonly openSession: () => Promise<OpenedSession>;
  readonly now: () => number;
};

export type RunnerOutcome =
  | {
      readonly kind: 'sealed';
      readonly ok: boolean;
      readonly refused: string | null;
      readonly sealed: string;
    }
  | { readonly kind: 'unopenable' };

async function openRequest(input: RunnerInput): Promise<ProdSqlRequest | null> {
  try {
    const key = await importPrivateKey(input.webCrypto, input.runnerPrivateKey);
    return parseProdSqlRequest(
      await open(input.webCrypto, key, input.sealedRequest)
    );
  } catch {
    return null;
  }
}

async function execute(
  input: RunnerInput,
  request: ProdSqlRequest
): Promise<ProdSqlResult> {
  let opened: OpenedSession;
  try {
    opened = await input.openSession();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      error: `Could not connect: ${message}`,
      refused: false,
    };
  }
  try {
    return await runReadOnly(opened.session, request, input.now);
  } finally {
    await opened.close().catch(() => undefined);
  }
}

export async function answerSealedRequest(
  input: RunnerInput
): Promise<RunnerOutcome> {
  const request = await openRequest(input);
  if (request === null) return { kind: 'unopenable' };
  const result = await execute(input, request);
  return {
    kind: 'sealed',
    ok: result.ok,
    refused: !result.ok && result.refused ? result.error : null,
    sealed: await seal(input.webCrypto, request.reply, JSON.stringify(result)),
  };
}
