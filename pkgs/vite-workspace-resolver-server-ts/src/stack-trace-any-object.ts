type PrepareStackTrace = NonNullable<ErrorConstructor['prepareStackTrace']>;

const nativeIsError: unknown = Reflect.get(Error, 'isError');

const INSTALLED_HOOK = Symbol('allowStackTracesOnAnyObject');

function isErrorObject(value: unknown): boolean {
  if (typeof nativeIsError !== 'function') return true;
  return Boolean(Reflect.apply(nativeIsError, undefined, [value]));
}

function formatFrame(frame: NodeJS.CallSite): string {
  const fn = frame.getFunctionName();
  const file = frame.getFileName() ?? '<anonymous>';
  const line = frame.getLineNumber();
  const col = frame.getColumnNumber();
  const loc =
    line === null
      ? file
      : `${file}:${String(line)}${col === null ? '' : `:${String(col)}`}`;
  return fn === null ? loc : `${fn} (${loc})`;
}

function formatStack(target: unknown, trace: readonly NodeJS.CallSite[]) {
  return [
    String(target),
    ...trace.map((frame) => `    at ${formatFrame(frame)}`),
  ].join('\n');
}

function isInstalledHook(hook: PrepareStackTrace): boolean {
  return Reflect.get(hook, INSTALLED_HOOK) === true;
}

function anyObjectHook(builtIn: PrepareStackTrace): PrepareStackTrace {
  function prepareAnyStackTrace(
    target: Error,
    trace: NodeJS.CallSite[]
  ): unknown {
    if (isErrorObject(target)) return builtIn(target, trace);
    return formatStack(target, trace);
  }
  return Object.assign(prepareAnyStackTrace, {
    [INSTALLED_HOOK]: true,
  }) satisfies PrepareStackTrace;
}

function isPrepareStackTrace(value: unknown): value is PrepareStackTrace {
  return typeof value === 'function';
}

export function allowStackTracesOnAnyObject(): void {
  const builtIn: unknown = Error.prepareStackTrace;
  if (!isPrepareStackTrace(builtIn) || isInstalledHook(builtIn)) return;
  Error.prepareStackTrace = anyObjectHook(builtIn);
}
