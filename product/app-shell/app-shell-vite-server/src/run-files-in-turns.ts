import type { Plugin } from 'vite';

const DOWNLOAD_HELPER = '\0vite/preload-helper.js';
const RUN_THE_SCREEN = 'return baseModule()';

const IN_TURNS = `const ran = new Set();
const nextTurn = (done) => {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => {
    port1.close();
    done();
  };
  port2.postMessage(null);
};
const rest = () => globalThis.scheduler?.yield?.() ?? new Promise(nextTurn);
async function runInTurns(files, importerUrl) {
  for (const file of files ?? []) {
    const { href } = new URL(assetsURL(file, importerUrl), import.meta.url);
    if (ran.has(href) || !href.endsWith('.js')) continue;
    await import(/* @vite-ignore */ href);
    ran.add(href);
    await rest();
  }
}`;

const EXPORTED_HELPER = 'export const __vitePreload =';

const FILES_FIRST = `;
const partOf = (part) => /import\\(["'\`]([^"'\`]+)["'\`]\\)/.exec(part)?.[1];
export const __vitePreload = async (part, files = [], from) => {
  const own = partOf(String(part));
  const wanted = files.map((file) => assetsURL(file, from));
  if (own !== undefined) wanted.push(new URL(own, import.meta.url).pathname);
  await Promise.all(wanted.map(fileArrives));
  return bring(part, files, from);
};`;

export function runFilesInTurns(): Plugin {
  return {
    name: 'run-files-in-turns',
    apply: 'build',
    transform: {
      order: 'pre',
      handler(code, id) {
        if (id !== DOWNLOAD_HELPER) return null;
        const around = code.split(RUN_THE_SCREEN);
        if (around.length !== 2)
          throw new Error('The download helper no longer runs a screen once');
        const inTurns =
          'return runInTurns(deps, importerUrl).then(() => baseModule())';
        return { code: `${IN_TURNS}\n${around.join(inTurns)}`, map: null };
      },
    },
  };
}

export function filesArriveFirst(): Plugin {
  return {
    name: 'files-arrive-first',
    apply: 'build',
    transform: {
      order: 'pre',
      handler(code, id) {
        if (id !== DOWNLOAD_HELPER) return null;
        if (!code.includes(EXPORTED_HELPER))
          return this.error('The preload helper of Vite has changed');
        return {
          code: [
            `import { fileArrives } from '@platform/ui-recovery-client/wall-arriving-files';`,
            code.replace(EXPORTED_HELPER, 'const bring ='),
            FILES_FIRST,
          ].join('\n'),
          map: null,
        };
      },
    },
  };
}
