function searchable(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[’']/g, '')
    .replaceAll('×', 'x')
    .toLowerCase();
}

/** Match words in any order, including keyboard spellings of Queen’s and 7×7. */
export function puzzleSearch(query: string) {
  const words = searchable(query).trim();
  if (!words) return undefined;
  const terms = words.split(/\s+/);
  return (label: string) => {
    const text = searchable(label);
    return terms.every((term) => text.includes(term));
  };
}
