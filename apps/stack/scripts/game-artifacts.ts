import { createHash } from 'node:crypto';
import type { Plugin } from 'vite';

type Chunk = {
  readonly type: 'chunk';
  readonly fileName: string;
  readonly code: string;
  readonly moduleIds: readonly string[];
  readonly imports: readonly string[];
  readonly facadeModuleId: string | null;
  readonly viteMetadata?:
    | { readonly importedCss: ReadonlySet<string> }
    | undefined;
};

function familyOf(path: string) {
  return /\/product\/games\/([\w-]+)\/.+\/src\/[\w-]+-game-client\.tsx?$/.exec(
    path
  )?.[1];
}

const hash = (text: string) => createHash('sha256').update(text).digest('hex');

export function gameArtifacts(chunks: readonly Chunk[]) {
  const host = chunks.find((chunk) =>
    chunk.moduleIds.some((path) =>
      path.endsWith(
        '/game-plugins-client/src/load-game-plugins-across-turns.ts'
      )
    )
  );
  const ui = chunks.flatMap((chunk) => {
    const family = familyOf(chunk.facadeModuleId ?? '');
    if (!family) return [];
    const rules = chunks
      .filter((entry) =>
        entry.moduleIds.some(
          (id) =>
            id.includes('/product/games/' + family + '/') &&
            /-shared\/src\/[\w-]+-game\.ts$/.test(id)
        )
      )
      .map((entry) => entry.fileName)
      .sort();
    if (!rules.length) return [];
    const dependencies = JSON.stringify([
      rules,
      [...chunk.imports].sort(),
      [...(chunk.viteMetadata?.importedCss ?? [])].sort(),
    ]);
    return [
      {
        family,
        file: chunk.fileName,
        integrity:
          'sha256-' + createHash('sha256').update(chunk.code).digest('base64'),
        compatibility: hash(dependencies),
        rules,
      },
    ];
  });
  return { host: host?.fileName ?? '', ui };
}

export function gameArtifactsPlugin(): Plugin {
  return {
    name: 'game-artifacts',
    apply: 'build',
    enforce: 'post',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const chunks = Object.values(bundle).flatMap((entry) =>
          entry.type === 'chunk' ? [entry] : []
        );
        const manifest = gameArtifacts(chunks);
        this.emitFile({
          type: 'asset',
          fileName: 'game-artifacts.json',
          source: JSON.stringify(manifest),
        });
      },
    },
  };
}
