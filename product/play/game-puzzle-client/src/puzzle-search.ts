function searchable(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[’']/g, '')
    .replaceAll('×', 'x')
    .toLowerCase();
}

export function puzzleSearch(query: string) {
  const words = searchable(query).trim();
  if (!words) return undefined;
  const terms = words.split(/\s+/);
  return (label: string) => {
    const text = searchable(label);
    return terms.every((term) => text.includes(term));
  };
}
