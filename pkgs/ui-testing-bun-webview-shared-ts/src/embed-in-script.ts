// JSON.stringify leaves <, >, / and Unicode line separators raw. In a script
// element those characters close the element or break the source line.
const SCRIPT_BREAKOUT = /[<>/\u2028\u2029]/g;

export function embedInScript(value: unknown): string {
  const json = JSON.stringify(value);
  if (typeof json !== 'string') {
    throw new TypeError('Cannot embed a value that JSON.stringify omits');
  }
  return json.replace(SCRIPT_BREAKOUT, (char) => {
    const code = char.charCodeAt(0).toString(16).padStart(4, '0');
    return `\\u${code}`;
  });
}
