import { present } from '@platform/assert-shared/present';
import type {
  MutationFailure,
  MutationRegistry,
} from '@platform/sync-engine-shared/mutations-types';
import {
  parseStandardSchema,
  schemaIssuesToFailures,
} from '@platform/sync-engine-shared/standard-schema';
import type { MutationRow, ReplayAuth } from './replay-mutation';

export type SingleMutationRollbackOutcome =
  | { readonly kind: 'rejected'; readonly failure: MutationFailure }
  | { readonly kind: 'duplicate' };

export class SingleMutationRollback extends Error {
  constructor(
    readonly mutation: MutationRow,
    readonly auth: ReplayAuth,
    readonly outcome: SingleMutationRollbackOutcome
  ) {
    present(mutation, 'single mutation rollback row');
    present(auth, 'single mutation rollback auth');
    super(
      outcome.kind === 'rejected'
        ? outcome.failure.message
        : 'duplicate mutation'
    );
    this.name = 'SingleMutationRollback';
  }
}

type ParsedArgsJson =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false };

const MAY_HOLD_UNSTORABLE_ESCAPE = /\\u(?:0000|[dD][89a-fA-F][0-9a-fA-F]{2})/;

const isUnstorableString = (text: string): boolean =>
  text.includes('\0') || !text.isWellFormed();

function parseArgsJson(args: string): ParsedArgsJson {
  try {
    if (!args.isWellFormed() || MAY_HOLD_UNSTORABLE_ESCAPE.test(args)) {
      let unstorable = false;
      const value: unknown = JSON.parse(args, (key, entry: unknown) => {
        if (
          isUnstorableString(key) ||
          (typeof entry === 'string' && isUnstorableString(entry))
        )
          unstorable = true;
        return entry;
      });
      return unstorable ? { ok: false } : { ok: true, value };
    }
    return { ok: true, value: JSON.parse(args) as unknown };
  } catch (e) {
    if (e instanceof SyntaxError) return { ok: false };
    throw e;
  }
}

export type PreparedMutationInput =
  | {
      readonly ok: true;
      readonly mutation: NonNullable<MutationRegistry[string]>;
      readonly parsedValue: unknown;
    }
  | { readonly ok: false; readonly failure: MutationFailure };

export async function preparseMutationInput(
  registry: MutationRegistry,
  m: Pick<MutationRow, 'name' | 'args'>
): Promise<PreparedMutationInput> {
  const mutation = registry[m.name];
  if (mutation === undefined) {
    return {
      ok: false,
      failure: {
        rule: m.name,
        code: 'UNKNOWN_MUTATION',
        message: 'Unknown operation.',
      },
    };
  }

  const rawArgs = parseArgsJson(m.args);
  if (!rawArgs.ok) {
    return {
      ok: false,
      failure: {
        rule: m.name,
        code: 'INVALID_ARGS',
        message: 'Malformed mutation args.',
      },
    };
  }

  const parsed = await parseStandardSchema(mutation.args, rawArgs.value);
  if (!parsed.ok) {
    const failure = present(
      schemaIssuesToFailures(parsed.issues, m.name)[0],
      'the first schema issue of a rejected mutation'
    );
    return { ok: false, failure };
  }

  return { ok: true, mutation, parsedValue: parsed.value };
}
