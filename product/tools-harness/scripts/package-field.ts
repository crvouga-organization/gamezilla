import { field, SetupError } from '@platform/os-server/tool-form';
export const packageField = (required = false) =>
  ({ task: 'report', subject: required ? 'cache' : 'dependencies' }) as const;
export function packageName(form: FormData) {
  const name = field(form, 'pkg');
  if (name && !/^@(product|platform|apps)\/[a-z0-9-]+$/.test(name))
    throw new SetupError('Use the full package name including its scope.');
  return name;
}
