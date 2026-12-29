import { Unavailable } from './factory-availability';

export type Spawn = (
  name: string,
  args: readonly string[],
  input?: string
) => { status: number | null; stdout: string; stderr: string };
export type Command = (
  name: string,
  args: readonly string[],
  input?: string
) => string;

const REJECTED = /HTTP (?:400|401|404|422)\b/;

export function commands(spawn: Spawn): Command {
  return (name, args, input) => {
    const result = spawn(name, args, input);
    const nothingFound =
      name === 'git' && args[0] === 'grep' && result.status === 1;
    if (result.status === 0 || nothingFound) return result.stdout;
    if (name === 'gh' && REJECTED.test(result.stderr))
      throw new Error(
        'GitHub rejected the request. Check credentials, permissions and repository state.'
      );
    throw new Unavailable(`${name} ${args[0] ?? ''} failed`);
  };
}
