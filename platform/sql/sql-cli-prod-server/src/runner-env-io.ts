// @io-wall-ok environment
export type RunnerEnv = {
  readonly sealedRequest: string;
  readonly runnerPrivateKey: string;
  readonly databaseUrl: string;
};

function read(name: string): string {
  return process.env[name]?.trim() ?? '';
}

export function readRunnerEnv(): RunnerEnv {
  return {
    sealedRequest: read('PROD_SQL_REQUEST'),
    runnerPrivateKey: read('PROD_SQL_RUNNER_PRIVATE_KEY'),
    databaseUrl: read('OBS_READONLY_DATABASE_URL'),
  };
}
