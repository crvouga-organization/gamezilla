let fatal = false;
let logged = false;

export function isBootFatal(): boolean {
  return fatal;
}

export function markBootFatal(): boolean {
  fatal = true;
  const shouldLog = !logged;
  logged = true;
  return shouldLog;
}
