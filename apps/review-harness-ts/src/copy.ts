// @io-wall-ok platform
export function copyNote(note: string) {
  return navigator.clipboard.writeText(note);
}
