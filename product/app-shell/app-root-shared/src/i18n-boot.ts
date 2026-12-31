import { i18n, setupI18n } from '@lingui/core';

type InlineCompiledToken =
  | string
  | [string]
  | [string, 'plural', Record<string, InlineCompiledMessage>];
type InlineCompiledMessage = InlineCompiledToken[];

function visitBlocks(
  input: string,
  visit: (text: string, body?: string) => void
): void {
  let depth = 0;
  let start = 0;
  let open = 0;
  for (let i = 0; i < input.length; i++) {
    if (input[i] === '{') {
      if (depth === 0) open = i;
      depth++;
    } else if (input[i] === '}' && depth > 0) {
      depth--;
      if (depth === 0) {
        visit(input.slice(start, open), input.slice(open + 1, i));
        start = i + 1;
      }
    }
  }
  if (depth > 0) {
    visit(input.slice(start, open));
    start = open;
  }
  if (start < input.length) visit(input.slice(start));
}

function placeholder(body: string): InlineCompiledToken {
  const name = body.split(',', 1)[0]?.trim() ?? '';
  const plural = /^[^,]*,\s*plural\s*,(.*)$/s.exec(body);
  if (!plural) return [name];
  const cases: Record<string, InlineCompiledMessage> = {};
  visitBlocks(plural[1] ?? '', (key, message) => {
    if (message !== undefined)
      cases[key.trim().replace(/^=/, '')] = compileParts(message);
  });
  return [name, 'plural', cases];
}

function compileParts(
  input: string,
  parseField?: (body: string) => InlineCompiledToken
): InlineCompiledMessage {
  const tokens: InlineCompiledMessage = [];
  visitBlocks(input, (text, body) => {
    if (!parseField) tokens.push(...text.split(/(#)/).filter(Boolean));
    else if (text) tokens.push(text);
    if (body !== undefined)
      tokens.push(parseField ? parseField(body) : [body.trim()]);
  });
  return tokens;
}

export function compileInlineMessage(input: string): InlineCompiledMessage {
  return input.includes('{') ? compileParts(input, placeholder) : [input];
}

export function initializeLanguage(instance = setupI18n()) {
  instance.setMessagesCompiler(compileInlineMessage);
  instance.loadAndActivate({ locale: 'en', messages: {} });
  return instance;
}

initializeLanguage(i18n);

export { i18n };

export function isolateName(name: string): string {
  return `\u2068${name}\u2069`;
}
