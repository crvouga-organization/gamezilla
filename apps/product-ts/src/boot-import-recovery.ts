// @io-wall-ok storage

export function handleBootImportFailure(error: unknown): void {
  const normalized = error instanceof Error ? error : new Error(String(error));
  document.dispatchEvent(
    new CustomEvent('product-crash', { detail: normalized })
  );
  const recoveryKey = 'dev-startup-recovery';
  try {
    if (sessionStorage.getItem(recoveryKey) === null) {
      sessionStorage.setItem(recoveryKey, '1');
      location.reload();
      return;
    }
  } catch {
    throw normalized;
  }
  throw normalized;
}
