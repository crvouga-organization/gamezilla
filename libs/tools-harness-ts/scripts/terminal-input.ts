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

const desktopLauncher =
  /['"](?:xdg-open|start_ui_server)['"]|\bstart_ui_server\s*\(|['"]bun['"],\s*['"]x['"],\s*['"]open['"]/;
function scriptInput(path: string, text: string) {
  return (
    desktopLauncher.test(text) ||
    hasInput(path, text) ||
    login.test(text.replace(/['"]\s*,\s*['"]/g, ' '))
  );
}

function competingTool(path: string, text: string) {
  if (path === 'tools.ts') return false;
  if (/['"][^'"]*\/setup-web(?:\.ts)?['"]/.test(text)) return true;
  return (
    path.includes('/scripts/tools/') &&
    /(?:from\s*|import\s*\(\s*)['"](?:\.\/|[^'"]*\/scripts\/tools\/)/.test(text)
  );
}

function isScript(path: string, text: string) {
  return (
    /(?:^|\/)(?:scripts|bin|workspace|cli)\/|\.(?:py|ps1)$/.test(path) ||
    /(?:process|Bun)\.stdin|readFileSync\s*\(\s*0\b|\/dev\/tty|setRawMode|\.question\s*\(|\b(?:prompt|confirm)\(\s*[\x22\x27\x60]/.test(
      text
    ) ||
    text.startsWith('#!')
  );
}

const toolUiImport =
  /(?:\bfrom\s*|(?<!@)\b(?:import|require)\s*\(?\s*)['"`]([^'"\s`;)]+)/g;
const toolsOnly =
  /^(?:@heroui(?:-pro)?\/|@gravity-ui\/icons$|react(?:-dom)?(?:\/|$)|gamezilla-tools-ui$)|(?:^|\/)tools-ui(?:\/|$)/;
const obsoleteUi = /^(?:htmx\.org|bulma|@picocss\/pico)(?:\/|$)/;
const toolsModules =
  /^(?:\.\/[^/]+|react|react-dom\/client|@gravity-ui\/icons|@heroui(?:-pro)?\/[\w/-]+|@tailwindcss\/vite|vite)$/;

const toolStyles = new Set([
  '@import "tailwindcss" source(none);',
  '@source "./*.tsx";',
  '@import "@heroui/styles";',
  '@import "@heroui-pro/react/css/components/native-select.css";',
  '@import "@heroui-pro/react/css/components/drop-zone.css";',
]);

function mixesUi(path: string, text: string) {
  const tools = path.startsWith('tools-ui/');
  if (path.endsWith('package.json')) {
    return tools
      ? /"(?:@(?:pkgs|apps|libs)\/[^"]+|solid-js|bulma|htmx\.org|@picocss\/pico)"\s*:/.test(
          text
        )
      : /"(?:@heroui(?:-pro)?\/[^"]+|gamezilla-tools-ui|react|react-dom|bulma|htmx\.org|@picocss\/pico)"\s*:/.test(
          text
        );
  }
  if (tools && path.endsWith('.css'))
    return (
      path !== 'tools-ui/styles.css' ||
      text
        .split('\n')
        .some((line) => line.trim() && !toolStyles.has(line.trim()))
    );
  if (
    tools &&
    path.endsWith('.tsx') &&
    /<(?:a|button|form|label|select|textarea|details|dialog|progress|style)\b|<input\b(?!\s+type="hidden")|\bstyle=\{/.test(
      text
    )
  )
    return true;
  return mixedImports(path, text, tools);
}

function mixedImports(path: string, text: string, tools: boolean) {
  if (
    !tools &&
    !/(?:heroui|gravity-ui|react|tools-ui|htmx|bulma|picocss)/.test(text)
  )
    return false;
  const source = tools
    ? text.replace(
        /import type \{ Screen \} from '\.\.\/pkgs\/os-server-ts\/src\/setup-screen';/g,
        ''
      )
    : text;
  const imports = path.endsWith('.css')
    ? /(?:@(?:import|source)\s*|url\(\s*)['"]?([^'"\s;)]+)/g
    : toolUiImport;
  for (const [, id] of source.matchAll(imports)) {
    if (!id) continue;
    if (
      tools ? !toolsModules.test(id) : toolsOnly.test(id) || obsoleteUi.test(id)
    )
      return true;
  }
  return false;
}

export function terminalViolations(path: string, text: string): string[] {
  if (
    /(?:\.test\.|\/tests\/|^tests\/|\/workspace-run-fixture\.ts$|\/workflow-remote-tty-fixture\.ts$)/.test(
      path
    )
  )
    return [];
  if (mixesUi(path, text))
    return [
      path +
        ' mixes UI stacks. Keep React and HeroUI in tools-ui and Solid and the product design system in the app.',
    ];
  if (competingTool(path, text))
    return [
      path +
        ' must register with Tools and import only shared helpers, without starting a server or loading another tool.',
    ];
  const command =
    /(?:\.sh$|\.bash$|^\.github\/.*\.ya?ml$|^mise-tasks\/|package\.json$|mise\.toml$)/.test(
      path
    );
  const script = command || isScript(path, text);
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
