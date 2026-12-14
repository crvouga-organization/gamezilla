function decorativeMark(markSvg: string): string {
  return markSvg.replace(
    /^<svg\b/,
    '<svg aria-hidden="true" focusable="false"'
  );
}

export function identityArtwork(
  data:
    | { usage: 'named'; name: string; mark: string }
    | { usage: 'decorative'; mark: string }
) {
  if (data.usage === 'decorative') return decorativeMark(data.mark);
  const title = data.name.replaceAll(
    /[&<>"']/g,
    (character) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&apos;',
      })[character] ?? character
  );
  const opening = /<svg\b[^>]*>/.exec(data.mark);
  if (opening === null)
    throw new Error('Brand mark artwork has no opening <svg> tag');
  const at = opening.index + opening[0].length;
  const svg = data.mark;
  return `${svg.slice(0, at)}<title>${title}</title>${svg.slice(at)}\n`;
}
