// @io-wall-ok timers
import { sendReleaseRequest } from './release-context.ts';

export function releaseRunReader(
  repository: string,
  token: string,
  runId: string
) {
  if (!/^\d+$/.test(runId)) throw new Error('Missing release run');
  const read = async (path: string): Promise<unknown> => {
    const response = await sendReleaseRequest(
      `https://api.github.com/repos/${repository}/actions/runs/${runId}/${path}`,
      {
        headers: {
          authorization: `Bearer ${token}`,
          accept: 'application/vnd.github+json',
        },
        signal: AbortSignal.timeout(5_000),
      }
    );
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`GitHub run answered ${String(response.status)}`);
    }
    return response.json();
  };
  return {
    jobs: () => read('jobs?filter=latest&per_page=100'),
    artifacts: (name: string) =>
      read(`artifacts?name=${encodeURIComponent(name)}`),
  };
}
