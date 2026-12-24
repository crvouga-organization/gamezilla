const SHELL_ONLY_BODY_MAX = 4000;

export function isBlankSnapshotHtml(html: string | undefined): boolean {
  if (html === undefined || html.trim() === '') return true;
  const bodyMatch = /<body[^>]*>([\s\S]*)<\/body>/i.exec(html);
  const bodyHtml = bodyMatch?.[1] ?? html;
  const text = bodyHtml
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\u00a0/g, ' ')
    .trim();
  if (text.length === 0) return true;
  if (bodyHtml.length < SHELL_ONLY_BODY_MAX && text.length < 8) return true;
  return false;
}
