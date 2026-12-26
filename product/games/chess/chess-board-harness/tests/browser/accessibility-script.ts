const SCRIPT_BREAKOUT = /[<>/\u2028\u2029]/g;

export function accessibilityScriptLiteral(value: string): string {
  return JSON.stringify(value).replace(SCRIPT_BREAKOUT, (char) => {
    const code = char.charCodeAt(0).toString(16).padStart(4, '0');
    return `\\u${code}`;
  });
}

export function accessibilityActionScript(script: string): string {
  return `(() => { ${script}; return window.boardExample.paint(); })()`;
}
