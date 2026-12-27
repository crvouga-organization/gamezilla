type TextMatcher = (text: string) => boolean;

const LITERAL = /^[a-z]+$/;
const OPTIONAL_ENDING = /(?:(?<=[a-z])[a-z]|\(\?:[a-z]+\))\?$/;

function requiredPart(term: string): string {
  return term.replace(OPTIONAL_ENDING, '');
}

export function anyTermMatcher(terms: readonly string[]): TextMatcher {
  const parts = [...new Set(terms.map(requiredPart))];
  const literals = parts.filter((part) => LITERAL.test(part));
  const patterns = parts.filter((part) => !LITERAL.test(part));
  const matchesPattern =
    patterns.length === 0 ? () => false : patternMatcher(patterns.join('|'));
  return (text) =>
    literals.some((literal) => text.includes(literal)) || matchesPattern(text);
}

export function patternMatcher(
  source: string,
  compile: (source: string) => RegExp = (pattern) => new RegExp(pattern)
): TextMatcher {
  let pattern: RegExp | undefined;
  return (text) => {
    pattern ??= compile(source);
    return pattern.test(text);
  };
}
