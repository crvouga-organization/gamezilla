import { heldScreenScript } from '@platform/ui-recovery-client/held-screen';
import { artifactDigest } from '@product/app-shell-vite-server/artifact-protection';
import type { Plugin } from 'vite';

export const RELEASE_SIGNAL_FILE = 'release.json';
export const CLIENT_BUILD_META = 'client-build';

const HASHED_NAME = /-[A-Za-z0-9_-]{8}(?=\.(?:js|css)\b)/g;

type BuiltFile =
  | { readonly type: 'chunk'; readonly code: string }
  | { readonly type: 'asset'; readonly source: string | Uint8Array };

export function clientBuild(
  bundle: Readonly<Record<string, BuiltFile>>,
  commit: string
): string {
  const neutral = (text: string) =>
    (commit === '' ? text : text.replaceAll(commit, '')).replace(
      HASHED_NAME,
      ''
    );
  const files = Object.entries(bundle).map(([path, file]) => {
    const content = file.type === 'chunk' ? file.code : file.source;
    return [
      neutral(path),
      artifactDigest(typeof content === 'string' ? neutral(content) : content),
    ].join(' ');
  });
  return artifactDigest(files.sort().join('\n')).slice(0, 32);
}

export function releaseSignal(
  environment: Readonly<Record<string, string | undefined>>
): Plugin {
  const commit = environment['VITE_COMMIT_HASH'] ?? '';
  const sequence = Number(environment['GITHUB_RUN_NUMBER'] ?? 0);
  if (!Number.isSafeInteger(sequence) || sequence < 0)
    throw new Error('Invalid release sequence');
  return {
    name: 'release-signal',
    apply: 'build',
    enforce: 'post',
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        const html = bundle['index.html'];
        if (html?.type !== 'asset') return;
        const client = clientBuild(bundle, commit);
        const page = String(html.source);
        if (!page.includes('</head>')) throw new Error('Missing document head');
        html.source = page.replace(
          '</head>',
          () =>
            `<meta name="${CLIENT_BUILD_META}" content="${client}.${String(sequence)}"><script>${heldScreenScript()}</script></head>`
        );
        this.emitFile({
          type: 'asset',
          fileName: RELEASE_SIGNAL_FILE,
          source: JSON.stringify({ client, sequence, commit }) + '\n',
        });
      },
    },
  };
}
