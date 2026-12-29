const PAGE_END = 'whole-page';

export function paintedWhole(page: Response): Response {
  if (!page.headers.get('content-type')?.startsWith('text/html')) return page;
  return new HTMLRewriter()
    .on('head', {
      element: (head) => {
        head.prepend(
          `<link rel="expect" href="#${PAGE_END}" blocking="render">`,
          { html: true }
        );
      },
    })
    .on('body', {
      element: (body) => {
        body.append(`<i id="${PAGE_END}" hidden></i>`, { html: true });
      },
    })
    .transform(page);
}
