// @io-wall-ok process
import type { Gh } from '@platform/sql-cli-prod-shared/client';

export const gh: Gh = async (args, stdin, options) => {
  const child = Bun.spawn(['gh', ...args], {
    stdin: stdin === undefined ? 'ignore' : new TextEncoder().encode(stdin),
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [out, err, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (code !== 0)
    throw new Error(
      `gh ${args.slice(0, 2).join(' ')} failed: ${err.trim() || out.trim()}`
    );
  return options?.withStderr === true ? `${out}\n${err}`.trim() : out.trim();
};
