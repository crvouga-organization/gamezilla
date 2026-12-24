function hashTopic(topic: string): number {
  let hash = 2166136261;
  for (let i = 0; i < topic.length; i += 1) {
    hash ^= topic.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

export function roomAuthority<T>(nodes: readonly T[], topic: string): T {
  if (nodes.length === 0) throw new Error('No server for room topic');
  const node = nodes[hashTopic(topic) % nodes.length];
  if (node === undefined) throw new Error('No server for room topic');
  return node;
}

export function localRoomPeers(ports: string | undefined): readonly string[] {
  if (!ports) return [];
  return ports.split(',').map((value) => {
    const port = Number(value);
    if (
      !Number.isInteger(port) ||
      port < 1 ||
      port > 65535 ||
      String(port) !== value
    )
      throw new Error('Invalid local room port');
    return 'http://127.0.0.1:' + value;
  });
}
