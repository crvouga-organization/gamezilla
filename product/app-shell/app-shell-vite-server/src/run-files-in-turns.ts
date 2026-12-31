import type { Plugin } from 'vite';

const DOWNLOAD_HELPER = '\0vite/preload-helper.js';
const RUN_THE_SCREEN = 'return baseModule()';
const WAIT_FOR_STYLES = 'return promise.then(';
const PRELOAD_EVERYTHING = 'allSettled(deps.map(';
const PRELOAD_THE_STYLES = 'allSettled(stylesOf(deps).map(';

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
const isScript = (file) => file.endsWith('.js');
const stylesOf = (files) => files.filter((file) => !isScript(file));
const arrivals = new Map();
const download = async (href) => {
  try {
    const address = import.meta.resolve?.(href) ?? href;
    if (document.getElementById('downloaded-' + address)?.href === address) return;
    const answer = await fetch(address, { credentials: 'same-origin' });
    await answer.arrayBuffer();
    if (answer.ok) return;
  } catch {}
  arrivals.delete(href);
  throw new Error('Failed to fetch dynamically imported module: ' + href);
};
const arrival = (href) => {
  const known = arrivals.get(href) ?? download(href);
  arrivals.set(href, known);
  return known;
};
function downloadScripts(files, importerUrl) {
  const awaited = (files ?? [])
    .filter(isScript)
    .map((file) => new URL(assetsURL(file, importerUrl), import.meta.url).href)
    .filter((href) => !ran.has(href))
    .map((href) => ({ href, arrived: arrival(href) }));
  for (const { arrived } of awaited) arrived.catch(() => undefined);
  return awaited;
}
async function runInTurns(awaited) {
  for (const { href, arrived } of awaited) {
    if (ran.has(href)) continue;
    await arrived;
    await import(/* @vite-ignore */ href);
    ran.add(href);
    await rest();
  }
}`;

const EXPORTED_HELPER = 'export const __vitePreload =';

const FILES_FIRST = `;
const partOf = (part) => /import\\(["'\`]([^"'\`]+)["'\`]\\)/.exec(part)?.[1];
const resolveFile = (href) => {
  try {
    const resolved = import.meta.resolve?.(href) ?? href;
    const url = new URL(resolved, import.meta.url);
    return url.origin === new URL(import.meta.url).origin
      ? url.pathname
      : url.href;
  } catch {
    return href;
  }
};
export const __vitePreload = async (part, files = [], from) => {
  const own = partOf(String(part));
  const wanted = files.map((file) => resolveFile(assetsURL(file, from)));
  if (own !== undefined && !own.includes('/language-catalogue-'))
    wanted.push(resolveFile(new URL(own, import.meta.url).href));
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
        if (code.split(PRELOAD_EVERYTHING).length !== 2)
          throw new Error('The download helper no longer preloads files once');
        if (code.split(WAIT_FOR_STYLES).length !== 2)
          throw new Error(
            'The download helper no longer waits for styles once'
          );
        const inTurns = 'return runInTurns(scripts).then(() => baseModule())';
        const helper = around
          .join(inTurns)
          .replace(
            WAIT_FOR_STYLES,
            `const scripts = downloadScripts(deps, importerUrl);\n${WAIT_FOR_STYLES}`
          )
          .replace(PRELOAD_EVERYTHING, PRELOAD_THE_STYLES);
        return { code: `${IN_TURNS}\n${helper}`, map: null };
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
