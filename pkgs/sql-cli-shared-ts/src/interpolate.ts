function orEmpty(text: string | undefined): string {
  return text ?? '';
}

function formatInterpolationValue(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    typeof value === 'bigint' ||
    typeof value === 'symbol'
  ) {
    return String(value);
  }
  return orEmpty(JSON.stringify(value));
}

export function interpolateTaggedTemplate(
  strings: TemplateStringsArray,
  values: readonly unknown[]
): string {
  let out = '';
  for (let i = 0; i < strings.length; i++) {
    out += strings.raw[i] ?? strings[i] ?? '';
    if (i < values.length) {
      out += formatInterpolationValue(values[i]);
    }
  }
  return out;
}
