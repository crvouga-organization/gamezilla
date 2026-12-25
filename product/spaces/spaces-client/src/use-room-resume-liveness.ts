import { useAppLifecycle } from '@platform/device-client/solid';
import { onAppResume } from '@platform/device-shared/web-app-lifecycle';
import type { ClientTransport } from '@platform/room-shared/transport';
import { type Accessor, createEffect } from 'solid-js';

export function useRoomResumeLiveness(
  transport: Accessor<ClientTransport | null>
): void {
  const lifecycle = useAppLifecycle();
  createEffect(transport, (current) => {
    if (current === null) return;
    const probe = current.probeLiveness?.bind(current);
    if (probe === undefined) return;
    return onAppResume(lifecycle, probe);
  });
}
