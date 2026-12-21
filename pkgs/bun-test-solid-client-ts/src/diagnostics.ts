import { type DiagnosticEvent, OBSERVE } from 'solid-js';

export function observeSolidDiagnostics(): () => void {
  if (!OBSERVE)
    throw new Error('Solid diagnostics unavailable in this test build');
  let first: DiagnosticEvent | undefined;
  let count = 0;
  const stop = OBSERVE.diagnostics.subscribe((event) => {
    if (event.severity === 'info') return;
    first ??= event;
    count++;
  });
  return () => {
    stop();
    if (!first) return;
    const location =
      first.loc ?? first.ownerPath?.join(' > ') ?? first.ownerName;
    throw new Error(
      `Solid reported ${String(count)} diagnostic(s). First was ${first.code}${location ? ` in ${location}` : ''}\n${first.message}`
    );
  };
}
