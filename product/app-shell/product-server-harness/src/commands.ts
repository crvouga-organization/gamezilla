import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import { APP } from '@product/app-shell-shared/app-subs';
import { MUTATION_ACTIONS } from '@product/permissions-shared/mutation-actions';

const registry = await APP.mutations();

export type Command = {
  readonly name: string;
  readonly right: string;
  readonly schema: unknown;
  readonly isValid: (args: unknown) => boolean;
  readonly needsConnection: boolean;
};

type Schema = (typeof registry)[string]['args'];

const HOLDS_UNSTORABLE_CHAR =
  /(?<!\\)(?:\\\\)*\\u(?:0000|[dD][89a-fA-F][0-9a-fA-F]{2})/;

function isAcceptedBy(schema: Schema, args: unknown): boolean {
  if (HOLDS_UNSTORABLE_CHAR.test(JSON.stringify(args) ?? '')) return false;
  const outcome = schema['~standard'].validate(args);
  assert.ok(!(outcome instanceof Promise), 'arguments are checked at once');
  return outcome.issues === undefined;
}

export const COMMANDS: ReadonlyMap<string, Command> = new Map(
  Object.entries(registry)
    .sort(([one], [other]) => (one < other ? -1 : 1))
    .map(([name, mutation]) => [
      name,
      {
        name,
        right: present(
          MUTATION_ACTIONS[name],
          `the right that ${name} needs, in MUTATION_ACTIONS`
        ),
        schema: mutation.args,
        isValid: (args) => isAcceptedBy(mutation.args, args),
        needsConnection: mutation.requiresOnline === true,
      },
    ])
);

export function commandNamed(name: string): Command {
  return present(COMMANDS.get(name), `a registered command named ${name}`);
}

export type Fields = Readonly<Record<string, unknown>>;

export function fieldsOf(value: unknown): Fields {
  assert.ok(
    typeof value === 'object' && value !== null,
    'a schema definition is an object'
  );
  return Object.fromEntries(Object.entries(value));
}

export function fieldsIn(args: string): Fields {
  const parsed: unknown = JSON.parse(args);
  return typeof parsed === 'object' && parsed !== null ? fieldsOf(parsed) : {};
}

export type Definition = { readonly kind: string; readonly fields: Fields };

export function definitionOf(schema: unknown): Definition {
  assert.ok(
    typeof schema === 'object' && schema !== null && '_zod' in schema,
    'arguments are described by a zod schema'
  );
  const internals = schema._zod;
  assert.ok(
    typeof internals === 'object' && internals !== null && 'def' in internals,
    'a zod schema keeps its definition'
  );
  const fields = fieldsOf(internals.def);
  return { kind: String(fields['type']), fields };
}
