import ts from 'typescript';
import { walkSyntax } from './bounded-walk';

type SourceText = { readonly path: string; readonly text: string };

const STEADY_STATE_HOME = 'platform/std/clock-client/src/steady.ts';
const STANDALONE_PET = 'platform/ui/dinosaur-pet-client/';
const OF_THE_APP = /^(?:apps|platform|product)\/.*\/src\/.*\.tsx?$/;
const ONLY_SHOWN_TO_US = /\.(?:example|stories|test)\.tsx?$/;
const EFFECTS: ReadonlySet<string> = new Set([
  'createEffect',
  'createRenderEffect',
]);

const PLAIN_EFFECT =
  'use createSteadyEffect or createSteadyRenderEffect from @platform/clock-client/steady. A plain effect starts over whenever anything it reads is touched, even when nothing changed, so it undoes what a person just did, restarts timers and repeats sounds and requests';
const RESETTING_SIGNAL =
  'follow a subject with createSteadySignal from @platform/clock-client/steady. A signal that starts as a function forgets what was set whenever anything the function reads is touched, so any news overwrites what a person just did';

function adviceFor(node: ts.Node): string | undefined {
  if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression))
    return undefined;
  const { text: name } = node.expression;
  if (EFFECTS.has(name)) return PLAIN_EFFECT;
  const [start] = node.arguments;
  const followsSomething =
    start !== undefined &&
    (ts.isArrowFunction(start) || ts.isFunctionExpression(start));
  return name === 'createSignal' && followsSomething
    ? RESETTING_SIGNAL
    : undefined;
}

function violationsIn({ path, text }: SourceText): readonly string[] {
  const file = ts.createSourceFile(
    path,
    text,
    ts.ScriptTarget.Latest,
    true,
    path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );
  const found: string[] = [];
  walkSyntax(file, (node) => {
    const advice = adviceFor(node);
    if (advice === undefined) return;
    const { line } = file.getLineAndCharacterOfPosition(node.getStart());
    found.push(`${path}:${String(line + 1)}: ${advice}`);
  });
  return found;
}

export function steadyStateViolations(
  sources: readonly SourceText[]
): readonly string[] {
  return sources
    .filter(
      ({ path, text }) =>
        OF_THE_APP.test(path) &&
        !ONLY_SHOWN_TO_US.test(path) &&
        path !== STEADY_STATE_HOME &&
        !path.startsWith(STANDALONE_PET) &&
        /create(?:Effect|RenderEffect|Signal)\b/.test(text)
    )
    .flatMap(violationsIn);
}
