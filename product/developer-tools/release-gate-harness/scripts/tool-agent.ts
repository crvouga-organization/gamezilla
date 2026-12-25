// @io-wall-ok process filesystem
import { basename } from 'node:path';
import {
  type AgentSpec,
  type AgentTool,
  SetupError,
} from '@platform/os-server/tool-form';

const help = {
  commands: ['--list', '--describe ID', '--run ID [--stdin] [--apply]'],
  input:
    'Pipe one JSON object (up to 1 MiB) to --stdin. Omit optional fields. Arrays in descriptions are string choices. File inputs are host paths. Never put credentials in arguments.',
  writes:
    'Only pass --apply for authorized changes. Verify partial results before retrying. Reports may update local caches.',
  output:
    'One JSON object. Check ok and the exit status. Failures can include partial results.',
  example:
    'echo \'{"scope":"declared","pkg":"@platform/os-server"}\' | bun run tools --run deps:graph --stdin',
};
type Registry = {
  list: () => { id: string; title: string; group: string }[];
  select: (id: string) => Promise<AgentTool>;
};
async function readInput(): Promise<unknown> {
  if (process.stdin.isTTY)
    throw new SetupError('Pipe a JSON object to --stdin.');
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of Bun.stdin.stream()) {
    size += chunk.length;
    if (size > 1048576) throw new SetupError('Input exceeds 1 MiB.');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new SetupError('Expected a JSON object on stdin.');
  }
}
function strings(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((item) => typeof item === 'string')
  );
}
function append(
  form: FormData,
  key: string,
  type: AgentSpec['inputs'][string],
  value: unknown
) {
  if (type === 'boolean' && typeof value === 'boolean') {
    if (value) form.set(key, 'on');
  } else if (type === 'integer' && Number.isSafeInteger(value))
    form.set(key, String(value));
  else if (type === 'strings' && strings(value)) {
    for (const item of value) form.append(key, item);
  } else if (typeof value === 'string') appendString(form, key, type, value);
  else throw new SetupError('Invalid type for ' + key + '.');
}
function appendString(
  form: FormData,
  key: string,
  type: AgentSpec['inputs'][string],
  value: string
) {
  if (type === 'file') {
    const file = Bun.file(value);
    if (!file.size || file.size > 262144)
      throw new SetupError('Check file path and size for ' + key + '.');
    form.set(key, new File([file], basename(value), { lastModified: 0 }));
  } else if (type === 'string' || (Array.isArray(type) && type.includes(value)))
    form.set(key, value);
  else throw new SetupError('Invalid value for ' + key + '.');
}
function inputs(spec: AgentSpec, values: unknown) {
  if (!values || typeof values !== 'object' || Array.isArray(values))
    throw new SetupError('Expected a JSON object.');
  const form = new FormData();
  for (const [key, value] of Object.entries(values)) {
    const type = spec.inputs[key];
    if (!Object.hasOwn(spec.inputs, key) || !type)
      throw new SetupError('Unknown input. Check --describe.');
    append(form, key, type, value);
  }
  requireFields(form, spec.required ?? []);
  return form;
}
function requireFields(form: FormData, keys: readonly string[]) {
  for (const key of keys)
    if (!form.has(key) || !String(form.get(key)).trim())
      throw new SetupError('Missing ' + key + '.');
}
function validFlags(flags: string[]) {
  return (
    flags.every((f) => f === '--stdin' || f === '--apply') &&
    new Set(flags).size === flags.length
  );
}
function parse(args: string[]) {
  const [command, id, ...flags] = args;
  if (args.length === 1 && command === '--help') return { command } as const;
  if (args.length === 1 && command === '--list') return { command } as const;
  if (!id) throw new SetupError('Use --help for valid arguments.');
  if (command === '--describe' && !flags.length)
    return { command, id } as const;
  if (command === '--run' && validFlags(flags))
    return {
      command: '--run' as const,
      id,
      apply: flags.includes('--apply'),
      stdin: flags.includes('--stdin'),
    };
  throw new SetupError('Invalid arguments. Use --help.');
}
export async function agentRequest(
  args: string[],
  registry: Registry,
  read = readInput
) {
  try {
    const req = parse(args);
    if (req.command === '--help') return { ok: true, data: help };
    if (req.command === '--list') return { ok: true, data: registry.list() };
    const tool = await registry.select(req.id);
    const { execute, ...spec } = tool.agent;
    if (req.command === '--describe')
      return {
        ok: true,
        data: {
          id: req.id,
          title: tool.title,
          ...spec,
          requiresApply: Boolean(spec.writes),
        },
      };
    const form = inputs(spec, req.stdin ? await read() : {});
    authorize(spec, form, req.apply);
    return await run(execute ?? tool.submit, form);
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof SetupError
          ? error.message
          : 'Operation failed. Check host configuration and permissions.',
    };
  }
}

function authorize(spec: AgentSpec, form: FormData, apply: boolean) {
  if (apply || !spec.writes) return;
  if (spec.readOnlyScope && form.get('scope') === spec.readOnlyScope) return;
  throw new SetupError('Requires --apply. ' + spec.writes);
}

async function run(execute: AgentTool['submit'], form: FormData) {
  const page = await execute(form);
  if (!page.done)
    throw new SetupError('Incomplete operation. Check --describe.');
  return {
    ok: !page.failed,
    data: page.data ?? null,
    ...(page.failed
      ? {
          error:
            'Check the result for findings or partial changes before retrying.',
        }
      : {}),
  };
}
