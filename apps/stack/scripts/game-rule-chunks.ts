import { openingDocumentPaths } from './bundle-budget';
import {
  type BundleFile,
  reachablePaths,
  stagedDocumentPaths,
} from './bundle-closure';

function gameRuleChunks(
  files: readonly BundleFile[],
  game: string
): readonly string[] {
  return files
    .map((file) => file.path)
    .filter((path) => /^assets\/(.+)-[\w-]{8}\.js$/.exec(path)?.[1] === game);
}

export function gameRuleViolations(
  files: readonly BundleFile[],
  html: string,
  games: readonly string[]
): readonly string[] {
  const early = reachablePaths(files, [
    ...openingDocumentPaths(html),
    ...stagedDocumentPaths(html, 'opening-stages'),
    ...stagedDocumentPaths(html, 'staged:navigation'),
  ]);
  const chunks = new Map(
    games.map((game) => [game, gameRuleChunks(files, game)])
  );
  return [...chunks].flatMap(([game, own]) => {
    if (own.length === 0) return [`Missing the rules chunk of ${game}`];
    const reached = reachablePaths(files, own);
    const others = [...chunks]
      .filter(([, paths]) => paths.some((path) => reached.has(path)))
      .map(([other]) => other)
      .filter((other) => other !== game);
    return [
      ...(own.some((path) => early.has(path))
        ? [
            `${game} rules load with the opening or the first tap: a module they share with a screen was bundled into them, add it to a shared pack in game-chunks.ts`,
          ]
        : []),
      ...others.map(
        (other) =>
          `${game} rules import the ${other} chunk: add the module they share to a shared pack in game-chunks.ts`
      ),
    ];
  });
}
