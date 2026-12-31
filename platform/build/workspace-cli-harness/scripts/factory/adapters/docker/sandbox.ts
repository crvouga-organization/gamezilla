export type Run = (
  name: string,
  args: readonly string[],
  limitMs: number
) => { status: number | null; stdout: string; stderr: string };

export type ContainerSettings = {
  readonly image: string;
  readonly root: string;
  readonly user: string;
  readonly path: string;
  readonly readOnly: readonly string[];
};
export type Container = (
  command: string,
  seconds: number
) => { ok: boolean; text: string };

const SHOWN = 6000;
export const SANDBOX_IMAGE = 'factory-box';
export const SANDBOX_DOCKERFILE = `FROM ubuntu:24.04@sha256:541f4bc68ba6724c7bbf055e3f8e9fd1be134f690a5521a22e7904249ed82f09
RUN apt-get update && apt-get install -y --no-install-recommends git libatomic1 ca-certificates && rm -rf /var/lib/apt/lists/*
`;

export function containerArgs(
  { image, root, user, path, readOnly }: ContainerSettings,
  command: string,
  seconds: number
): string[] {
  return [
    'run',
    '--rm',
    '--network=none',
    '--cap-drop=ALL',
    '--security-opt=no-new-privileges',
    '--pids-limit=2048',
    `--user=${user}`,
    '--env=HOME=/tmp',
    '--env=CI=true',
    `--env=PATH=${path}`,
    `--volume=${root}:${root}`,
    ...[`${root}/.git`, ...readOnly].map((dir) => `--volume=${dir}:${dir}:ro`),
    `--workdir=${root}`,
    image,
    'timeout',
    '--kill-after=5',
    String(seconds),
    'bash',
    '-c',
    command,
  ];
}

export function clip(text: string, limit = SHOWN): string {
  if (text.length <= limit) return text;
  const head = Math.floor(limit / 4);
  return `${text.slice(0, head)}\n(${text.length - limit} characters not shown)\n${text.slice(head - limit)}`;
}

export function sandbox(run: Run, settings: ContainerSettings): Container {
  return (command, seconds) => {
    const result = run(
      'docker',
      containerArgs(settings, command, seconds),
      (seconds + 30) * 1000
    );
    const out = `${result.stdout}${result.stderr}`.trim();
    if (result.status === 124 || result.status === null)
      return { ok: false, text: clip(`${out}\nStopped after ${seconds} s.`) };
    return { ok: result.status === 0, text: clip(out) };
  };
}
