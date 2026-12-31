import { toOverview } from './wire';

export type RawIssueLabel =
  | string
  | {
      readonly name: string;
      readonly color?: string;
      readonly description?: string;
    };

export type Issue = {
  readonly id?: string;
  readonly number: number;
  readonly title: string;
  readonly url: string;
  readonly createdAt: string;
  readonly labels?: readonly RawIssueLabel[];
};

type AutoMergeRequest = {
  readonly enabledAt?: string;
  readonly mergeMethod?: string;
  readonly commitHeadline?: string | null;
  readonly commitBody?: string | null;
  readonly enabledBy?: {
    readonly login?: string;
    readonly name?: string;
  } | null;
};

export type Pull = {
  readonly id?: string;
  readonly author?: 'factory' | 'person';
  readonly number: number;
  readonly title: string;
  readonly url: string;
  readonly headRefName: string;
  readonly createdAt: string;
  readonly autoMergeRequest: AutoMergeRequest | null;
};

export type Run = {
  readonly databaseId: number;
  readonly displayTitle: string;
  readonly status: string;
  readonly conclusion: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly url: string;
  readonly event: string;
};

export type RepoVariable = {
  readonly name: string;
  readonly value: string;
};

export type PauseIssueSummary = {
  readonly id?: string;
  readonly number: number;
  readonly title: string;
  readonly url: string;
  readonly createdAt?: string;
};

export type ArmedPullSummary = {
  readonly id?: string;
  readonly number: number;
  readonly title: string;
  readonly url: string;
};

export type Overview = {
  readonly repo: string;
  readonly providers?: Readonly<Record<string, string>>;
  readonly links?: Readonly<Record<string, string>>;
  readonly fetchedAt: string;
  readonly stale: boolean;
  readonly errors: Record<string, string>;
  readonly status?: {
    readonly paused: boolean;
    readonly pauseIssues: readonly PauseIssueSummary[];
    readonly armed: readonly ArmedPullSummary[];
  };
  readonly variables?: readonly RepoVariable[];
  readonly queue?: readonly Issue[];
  readonly triage?: readonly Issue[];
  readonly pulls?: readonly Pull[];
  readonly factoryRuns?: readonly Run[];
  readonly runs?: readonly Run[];
};

export class AuthRequiredError extends Error {
  constructor(message = 'Console token required.') {
    super(message);
    this.name = 'AuthRequiredError';
  }
}

const TOKEN_KEY = 'factory-console-token';

export function getStoredToken(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string): void {
  try {
    const trimmed = token.trim();
    if (trimmed) sessionStorage.setItem(TOKEN_KEY, trimmed);
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch {}
}

export function clearStoredToken(): void {
  try {
    sessionStorage.removeItem(TOKEN_KEY);
  } catch {}
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

async function requestJson(
  path: string,
  body?: Record<string, unknown>
): Promise<unknown> {
  const token = getStoredToken();
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const res = await fetch(path, {
    ...(body !== undefined
      ? { method: 'POST', body: JSON.stringify(body) }
      : {}),
    headers,
  });

  if (res.status === 401) {
    throw new AuthRequiredError(
      'Console token required to access the factory API.'
    );
  }

  let parsed: unknown = null;
  try {
    parsed = await res.json();
  } catch {
    parsed = null;
  }

  const errorMessage =
    isRecord(parsed) && typeof parsed['error'] === 'string'
      ? parsed['error']
      : `HTTP ${res.status}`;

  if (!res.ok || (isRecord(parsed) && parsed['ok'] === false)) {
    throw new Error(errorMessage);
  }

  return parsed;
}

export async function fetchOverview(): Promise<Overview> {
  return toOverview(await requestJson('/api/overview'));
}

export type ActionResponse = {
  readonly ok: boolean;
  readonly message?: string;
  readonly [key: string]: unknown;
};

export async function act(
  action: string,
  body: Record<string, unknown> = {}
): Promise<ActionResponse> {
  const payload = await requestJson(`/api/${action}`, body);
  if (!isRecord(payload)) {
    return { ok: true };
  }
  return {
    ok: payload['ok'] !== false,
    ...(typeof payload['message'] === 'string'
      ? { message: payload['message'] }
      : {}),
    ...payload,
  };
}
