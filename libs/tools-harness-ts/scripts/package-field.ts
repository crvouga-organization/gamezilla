import { field, SetupError } from '@pkgs/os-server-ts/tool-form';
export const packageField = (required = false) =>
  '<label>Workspace package<small>Copy the name from the package manifest. Example <code>@pkgs/os-server-ts</code></small><input ' +
  (required ? 'required ' : '') +
  'name="pkg" pattern="@(?:libs|pkgs|apps)/[a-z0-9\\x2d]+" title="Use the full scoped package name, such as @pkgs/os-server-ts" placeholder="@pkgs/os-server-ts"></label>';
export function packageName(form: FormData) {
  const name = field(form, 'pkg');
  if (name && !/^@(libs|pkgs|apps)\/[a-z0-9-]+$/.test(name))
    throw new SetupError('Use the full package name including its scope.');
  return name;
}
