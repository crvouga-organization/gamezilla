import type { WorkerModulePlugin } from './worker-module-plugins';

export function emulatesWithoutAdminUiPlugin(): WorkerModulePlugin {
  return {
    name: 'worker-emulates-without-admin-ui',
    setup(build) {
      build.onResolve({ filter: /^\.\/admin-ui\.js$/ }, (args) =>
        args.resolveDir.endsWith('/emulates/runtime/dist')
          ? { path: 'emulates-admin-ui-disabled', namespace: 'emulates-stub' }
          : undefined
      );
      build.onLoad(
        { filter: /^emulates-admin-ui-disabled$/, namespace: 'emulates-stub' },
        () => ({
          contents:
            'export const adminClientScript = "";\nexport const adminClientSource = () => "";\nexport const membersClientSource = () => "";\n',
          loader: 'js',
        })
      );
      build.onLoad(
        { filter: /\/emulates\/runtime\/dist\/ui\.js$/, namespace: 'file' },
        () => ({
          contents:
            'export { CSS_RESET, scopeReset } from "../../ui/dist/reset.js";\n',
          loader: 'js',
        })
      );
      build.onLoad(
        {
          filter: /\/emulates\/stripe\/dist\/server-[A-Z0-9]+\.js$/,
          namespace: 'file',
        },
        () => ({
          contents:
            'export const notFoundPage = (msg) => String(msg ?? "Not Found");\n',
          loader: 'js',
        })
      );
    },
  };
}
