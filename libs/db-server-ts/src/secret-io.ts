// @io-wall-ok environment
export function fetchSecret(name: string): Promise<string> {
  return new Promise<string>((resolve) => {
    const value = process.env[name];
    if (typeof value === 'string' && value.trim().length > 0) {
      resolve(value);
      return;
    }
    throw new Error(
      `Secret ${name} is not set in the environment. Inject it via GitHub Actions Secrets/Variables or export it locally.`
    );
  });
}

export function fetchSecretFrom(_env: string, name: string): Promise<string> {
  return new Promise<string>((resolve) => {
    resolve(fetchSecret(name));
  });
}
