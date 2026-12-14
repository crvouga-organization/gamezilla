import { useRef, useState } from 'react';

function draftData(
  fields: string[],
  csrf: string | undefined,
  form: HTMLFormElement,
  upload?: HTMLInputElement
) {
  const data = new FormData();
  for (const name of fields) {
    const input = form.elements.namedItem(name);
    if (input instanceof HTMLInputElement || input instanceof HTMLSelectElement)
      data.set(name, input.value);
  }
  if (upload) {
    const file = upload.files?.[0];
    if (file) data.set(upload.name, file);
    else data.set('_removeFile', 'yes');
  }
  data.set('_csrf', csrf ?? '');
  return data;
}
async function save(url: string, data: FormData) {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'X-Draft': '1' },
      body: data,
      keepalive: !data.has('pem') && !data.has('cert'),
    });
    if (res.status === 200 || res.status === 422) return await res.text();
    return 'Draft not saved. Check the session.';
  } catch {
    return 'Draft not saved. Check your connection.';
  }
}

export function useDraft(names?: string, csrf?: string) {
  const fields = names?.split(',') ?? [];
  const [draft, setDraft] = useState('');
  const pending = useRef<Promise<void> | null>(null);
  const latest = useRef<FormData | null>(null);
  function edit(t: EventTarget, event: Event) {
    if (
      !(t instanceof HTMLInputElement || t instanceof HTMLSelectElement) ||
      !t.form
    )
      return;
    const upload =
      t instanceof HTMLInputElement && t.type === 'file' ? t : undefined;
    if (upload ? !(event instanceof CustomEvent) : !fields.includes(t.name))
      return;
    const url = t.form.action;
    const data = draftData(fields, csrf, t.form, upload);
    latest.current = data;
    setDraft('Saving…');
    async function write() {
      if (!upload && latest.current !== data) return;
      const result = await save(url, data);
      if (latest.current === data) setDraft(result);
    }
    pending.current = pending.current ? pending.current.then(write) : write();
  }
  return { draft, edit };
}
