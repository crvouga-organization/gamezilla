const packages =
  /['"](?:@clack\/(?:prompts|core)|@inquirer\/[^'"]+|inquirer|prompts|enquirer|prompt-sync|readline-sync|readline-promise|@inquirer)['"]/;
const terminal =
  /(?:\bsetRawMode\s*\(|\.\s*question\s*\(|(?:^|[^\w.])(?:(?:globalThis\.)?(?:prompt|confirm|alert))\s*\(|\/dev\/tty\b|\b(?:process\.stdin|Bun\.stdin)\s*(?:\.on\b|\.once\b|\.read\b|\.pipe\b)|\b(?:input|stdin)\s*:\s*(?:process|Bun)\.stdin\b|\bstdin\s*\.\s*(?:on|once|read)\s*\(|\bof\s+process\.stdin\b)/m;
const shell =
  /(?:^|["';&|\n]\s*|\bthen\s+)\s*(?:read(?:\s+-[a-zA-Z]+)*\s+\w+|select\s+\w+\s+in\b|fzf\b|gum\s+(?:choose|input|confirm))|(?:^|\s)read\s+-\w*[ps]\w*\b/m;
const login =
  /\b(?:turbo|vercel|wrangler|gh\s+auth|gcloud\s+auth(?:\s+application-default)?)\s+login\b(?![^\n;&|]*--with-token)/;
function hasInput(path: string, text: string) {
  if (/\.py$/.test(path)) return /\b(?:input|getpass)\s*\(/.test(text);
  if (/\.ps1$/i.test(path)) return /\bRead-Host\b/i.test(text);
  if (text.includes('--stdin')) return terminal.test(text);
  return (
    terminal.test(text) ||
    (/Bun\.stdin|readFileSync\s*\(\s*0\b/.test(text) &&
      !path.endsWith('determinism-catalog.ts'))
  );
}

function asks(text: string) {
  const commands = text
    .replace(/^[^\n]*<<<[^\n]*$/gm, '')
    .replace(/while\s+(?:IFS=\s*)?read\s+-r\s+[^;\n]+;\s*do/g, '');
  return shell.test(commands);
}

function scriptInput(path: string, text: string) {
  return (
    hasInput(path, text) || login.test(text.replace(/['"]\s*,\s*['"]/g, ' '))
  );
}

export function terminalViolations(path: string, text: string): string[] {
  if (
    /(?:\.test\.|\/tests\/|^tests\/|\/workspace-run-fixture\.ts$|\/workflow-remote-tty-fixture\.ts$)/.test(
      path
    )
  )
    return [];
  const command =
    /(?:\.sh$|\.bash$|^\.github\/.*\.ya?ml$|^mise-tasks\/|package\.json$|mise\.toml$)/.test(
      path
    );
  const script =
    command ||
    /(?:^|\/)(?:scripts|bin|workspace|cli)\/|\.(?:py|ps1)$/.test(path) ||
    /(?:process|Bun)\.stdin|readFileSync\s*\(\s*0\b|\/dev\/tty|setRawMode|\.question\s*\(|\b(?:prompt|confirm)\(\s*[\x22\x27\x60]/.test(
      text
    ) ||
    text.startsWith('#!');
  if (
    packages.test(text) ||
    (script && scriptInput(path, text)) ||
    (command && asks(text))
  )
    return [
      path +
        ' collects terminal input. Use a temporary HTML form and explicit automation inputs.',
    ];
  return [];
}
