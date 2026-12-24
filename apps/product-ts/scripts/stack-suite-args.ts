export function stackSuiteArgs(argv: readonly string[]) {
  const separator = argv.indexOf('--');
  const stack = separator < 0 ? argv : argv.slice(0, separator);
  const isSpec = (value: string) =>
    /(?:\.test\.[cm]?[jt]sx?|\.feature)$/.test(value);
  const controls: string[] = [];
  const suite: string[] = [];
  const values = stack.values();
  for (const value of values) {
    if (isSpec(value)) suite.push(value);
    else if (value === '-t' || value === '--test-name-pattern') {
      const pattern = values.next();
      if (pattern.done) throw new Error(`${value} needs a scenario pattern`);
      suite.push(value, pattern.value);
    } else controls.push(value);
  }
  controls.push('--no-local-seed');
  return {
    stack: controls,
    suite: [...suite, ...(separator < 0 ? [] : argv.slice(separator + 1))],
  };
}
