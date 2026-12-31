import {
  isComplaint,
  placeOf,
} from '@platform/test-page-client/library-complaints';
import { type DiagnosticEvent, OBSERVE } from 'solid-js';

export function observeSolidDiagnostics(): () => void {
  if (!OBSERVE)
    throw new Error('Solid diagnostics unavailable in this test build');
  let first: DiagnosticEvent | undefined;
  let count = 0;
  const stop = OBSERVE.diagnostics.subscribe((event) => {
    if (!isComplaint(event)) return;
    first ??= event;
    count++;
  });
  return () => {
    stop();
    if (!first) return;
    throw new Error(
      `Solid reported ${String(count)} diagnostic(s). First was ${first.code}${placeOf(first)}\n${first.message}`
    );
  };
}
