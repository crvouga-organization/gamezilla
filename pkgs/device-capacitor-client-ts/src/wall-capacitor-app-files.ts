type PageFetch = (
  input: RequestInfo | URL,
  init?: RequestInit
) => Promise<Response>;

type Page = {
  fetch: PageFetch;
  readonly location: { readonly href: string };
};

const IOS_SCHEME_THAT_SERVES_MEDIA_WITHOUT_STATUS = 'capacitor:';

function readsAppFile(input: RequestInfo | URL, pageAddress: string): boolean {
  const address =
    typeof input === 'object' && 'url' in input ? input.url : String(input);
  const target = new URL(address, pageAddress);
  return (
    target.protocol === IOS_SCHEME_THAT_SERVES_MEDIA_WITHOUT_STATUS &&
    target.host === new URL(pageAddress).host
  );
}

export function answerAppFileReads(page: Page): void {
  const read = page.fetch.bind(page);
  page.fetch = async (input, init) => {
    const response = await read(input, init);
    if (response.status !== 0 || !readsAppFile(input, page.location.href)) {
      return response;
    }
    return new Response(await response.arrayBuffer(), {
      status: 200,
      headers: response.headers,
    });
  };
}
