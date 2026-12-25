// @io-wall-ok process timers
import { tmpdir } from 'node:os';

export const temporaryFolder = tmpdir();

export function pause(ms: number): Promise<void> {
  return Bun.sleep(ms);
}

const CHECK_MS = 20;
const MOST_CHECKS = 500;
const ADDRESS = /DevTools listening on (?<address>ws:\S+)/;

async function addressIn(output: ReadableStream<Uint8Array>): Promise<string> {
  const told = Promise.withResolvers<string>();
  const read = async (): Promise<void> => {
    const decoder = new TextDecoder();
    let text = '';
    for await (const part of output) {
      text += decoder.decode(part, { stream: true });
      const address = ADDRESS.exec(text)?.groups?.['address'];
      if (address !== undefined) told.resolve(address);
    }
    told.reject(new Error(`Chromium did not start: ${text.slice(0, 500)}`));
  };
  void read().catch(told.reject);
  return told.promise;
}

export async function startChromiumProgram(
  program: string,
  folder: string
): Promise<{
  readonly address: string;
  readonly isOver: () => boolean;
  readonly over: Promise<unknown>;
}> {
  const started = Bun.spawn(
    [
      program,
      '--headless=new',
      '--no-first-run',
      '--no-sandbox',
      '--disable-gpu',
      '--password-store=basic',
      '--remote-debugging-port=0',
      `--user-data-dir=${folder}`,
      'about:blank',
    ],
    { stdout: 'ignore', stderr: 'pipe' }
  );
  return {
    address: await addressIn(started.stderr),
    isOver: () => started.exitCode !== null,
    over: started.exited,
  };
}

function isRunning(folder: string): boolean {
  return Bun.spawnSync(['pgrep', '-f', folder]).exitCode === 0;
}

export async function killProgramsUsing(folder: string): Promise<void> {
  for (let checks = 0; checks < MOST_CHECKS; checks += 1) {
    if (!isRunning(folder)) return;
    Bun.spawnSync(['pkill', '-KILL', '-f', folder]);
    await pause(CHECK_MS);
  }
  throw new Error(`programs using ${folder} do not stop`);
}
