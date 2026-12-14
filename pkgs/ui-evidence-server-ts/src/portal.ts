import { escapeHtml } from './escape-html';
export function captivePortal(title: string) {
  return (
    '<!doctype html><html><head><title>' +
    escapeHtml(title) +
    '</title></head>' +
    '<body><form action="/login"><button>Connect</button></form></body></html>'
  );
}
