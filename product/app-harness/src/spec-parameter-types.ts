// @io-wall-ok filesystem dynamic
import type { ParameterTypeSpec } from '@platform/gherkin-shared/registry';
import {
  bundledRegistrations,
  ownedRegistrations,
} from './owned-registrations';

function validPattern(value: unknown): boolean {
  if (value instanceof RegExp) return true;
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    Array.from(value).every((pattern) => pattern instanceof RegExp)
  );
}

function validName(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z][a-zA-Z0-9]*$/.test(value);
}

function isParameter(value: unknown): value is ParameterTypeSpec {
  return (
    typeof value === 'object' &&
    value !== null &&
    'name' in value &&
    validName(value.name) &&
    'regexp' in value &&
    validPattern(value.regexp) &&
    'transformer' in value &&
    typeof value.transformer === 'function' &&
    (!('preferForRegexpMatch' in value) ||
      typeof value.preferForRegexpMatch === 'boolean')
  );
}

function parameterList(file: string, module: unknown): readonly unknown[] {
  if (
    typeof module !== 'object' ||
    module === null ||
    !('PARAMETER_TYPES' in module) ||
    !Object.hasOwn(module, 'PARAMETER_TYPES') ||
    !Array.isArray(module.PARAMETER_TYPES) ||
    !module.PARAMETER_TYPES.length
  )
    throw new Error(file + ' does not export nonempty PARAMETER_TYPES');
  return module.PARAMETER_TYPES;
}

export function parameterSpecs(
  entries: readonly { file: string; module: unknown }[]
): readonly ParameterTypeSpec[] {
  const result: ParameterTypeSpec[] = [];
  const names = new Set<string>();
  for (const { file, module } of entries) {
    for (const value of parameterList(file, module)) {
      if (!isParameter(value))
        throw new Error(file + ' contains a malformed parameter type');
      if (names.has(value.name))
        throw new Error(file + ' duplicates parameter type ' + value.name);
      names.add(value.name);
      result.push(value);
    }
  }
  if (!result.length) throw new Error('No parameter types found');
  return result;
}

async function discover() {
  if (typeof Bun === 'undefined') {
    return bundledRegistrations(
      'parameter',
      import.meta.glob('./parameter-types*.ts')
    );
  }
  const files = await ownedRegistrations(
    'parameter',
    import.meta.dir,
    new Bun.Glob('parameter-types*.ts').scanSync(import.meta.dir)
  );
  return files.map((file) => ({ file, load: () => import(`./${file}`) }));
}

async function loadParameterTypes() {
  const entries: { file: string; module: unknown }[] = [];
  for (const { file, load } of await discover())
    entries.push({ file, module: await load() });
  return parameterSpecs(entries);
}

export const SPEC_PARAMETER_TYPES = await loadParameterTypes();
