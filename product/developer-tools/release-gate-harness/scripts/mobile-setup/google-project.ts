// @io-wall-ok network timers
import { SetupError } from '@platform/os-server/tool-form';

export async function checkGoogleProject(
  id: string,
  token: string,
  request: (url: string, options: RequestInit) => Promise<Response> = fetch
) {
  const response = await request(
    'https://cloudresourcemanager.googleapis.com/v3/projects/' +
      encodeURIComponent(id),
    {
      headers: { Authorization: 'Bearer ' + token },
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    }
  ).catch(() => null);
  if (response?.status === 401)
    throw new SetupError(
      'Google rejected the access token. Get a fresh OAuth access token.'
    );
  if (!response?.ok)
    throw new SetupError(
      'Cannot read the Google Cloud project. Check the project ID, token permissions and connection.'
    );
  const project: unknown = await response.json().catch(() => null);
  if (
    !project ||
    typeof project !== 'object' ||
    !('projectId' in project) ||
    project.projectId !== id ||
    !('state' in project) ||
    project.state !== 'ACTIVE'
  )
    throw new SetupError(
      'Google did not return the requested active project. Check its status in Google Cloud.'
    );
}
