import { field, SetupError } from '@pkgs/os-server-ts/tool-form';
export const packageField =
  '<label>Workspace package<input name="pkg" placeholder="@pkgs/os-server-ts"></label>';
export function packageName(form: FormData) {
  const name = field(form, 'pkg');
  if (name && !/^@(libs|pkgs|apps)\/[a-z0-9-]+$/.test(name))
    throw new SetupError('Use the full package name including its scope.');
  return name;
}
