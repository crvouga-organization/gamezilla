import { basename, join } from 'node:path';
import { spawnCapture } from './spawn-capture';
import { type Captured, leanEnv, runTool } from './tool-run';

const LEAN_VERSION = '4.36.0';
const LEAN_BUILD_TIMEOUT_MS = 180_000;

export const ALLOWED_LEAN_AXIOMS: ReadonlySet<string> = new Set([
  'propext',
  'Classical.choice',
  'Quot.sound',
]);

const AXIOMS_LINE = /^'([^']+)' depends on axioms: \[([^\]]*)\]$/;
const NO_AXIOMS_LINE = /^'([^']+)' does not depend on any axioms$/;

function parseLeanAxioms(
  output: string
): ReadonlyMap<string, readonly string[]> {
  const found = new Map<string, readonly string[]>();
  for (const raw of output.split('\n')) {
    const line = raw.trim();
    const listed = AXIOMS_LINE.exec(line);
    if (listed?.[1] !== undefined && listed[2] !== undefined) {
      found.set(
        listed[1],
        listed[2]
          .split(',')
          .map((axiom) => axiom.trim())
          .filter((axiom) => axiom.length > 0)
      );
      continue;
    }
    const none = NO_AXIOMS_LINE.exec(line);
    if (none?.[1] !== undefined) found.set(none[1], []);
  }
  return found;
}

type LeanBuild = { readonly ok: boolean; readonly output: string };

export function createLeanProofs(
  formalDir: string,
  leanDir: string,
  sourceDir: string
) {
  const proofs = basename(sourceDir);
  function buildLean(): LeanBuild {
    const result = runTool('lake', ['build'], {
      cwd: leanDir,
      env: leanEnv(formalDir),
    });
    const problems = result.output
      .split('\n')
      .filter((line) => /\b(error|warning)\b/i.test(line));
    return {
      ok: result.status === 0 && problems.length === 0,
      output:
        result.status === null
          ? `lake did not run (${result.output}); run \`mise install\` at the repo root`
          : result.output,
    };
  }

  function runLeanFile(file: string, args: readonly string[] = []): Captured {
    return runTool('lake', ['env', 'lean', ...args, file], {
      cwd: leanDir,
      env: leanEnv(formalDir),
    });
  }

  function leanAxioms(): ReadonlyMap<string, readonly string[]> {
    const result = runLeanFile(`${proofs}/axioms.lean`);
    if (result.status !== 0) {
      throw new Error(`lean rejected the axiom probe:\n${result.output}`);
    }
    return parseLeanAxioms(result.output);
  }

  function leanVectors(): unknown {
    const result = runLeanFile(`${proofs}/vectors.lean`, ['--run']);
    if (result.status !== 0) {
      throw new Error(`lean vector generation failed:\n${result.output}`);
    }
    return JSON.parse(result.output);
  }

  return { buildLean, leanAxioms, leanVectors };
}

type LeanCheck = {
  readonly built: boolean;
  readonly output: string;
  readonly axiomsByTheorem: ReadonlyMap<string, readonly string[]>;
};

export async function checkLean(
  formalDir: string,
  proofs: string
): Promise<LeanCheck> {
  const env = leanEnv(formalDir);
  const leanDir = join(formalDir, 'lean');
  const build = await spawnCapture('lake', ['build'], {
    cwd: leanDir,
    timeoutMs: LEAN_BUILD_TIMEOUT_MS,
    env,
  });
  if (build.code !== 0) {
    return {
      built: false,
      output:
        build.code === null
          ? `lake did not run (${build.output}); run \`mise install\` at the repo root, which pins lean ${LEAN_VERSION}`
          : build.output,
      axiomsByTheorem: new Map(),
    };
  }
  const axioms = await spawnCapture(
    'lake',
    ['env', 'lean', `${proofs}/axioms.lean`],
    { cwd: leanDir, timeoutMs: LEAN_BUILD_TIMEOUT_MS, env }
  );
  return {
    built: axioms.code === 0,
    output: axioms.output,
    axiomsByTheorem: parseLeanAxioms(axioms.output),
  };
}
