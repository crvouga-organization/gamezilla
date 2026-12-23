import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { OpfsDirHandle, OpfsFileHandle } from './opfs';
import { notFoundError } from './opfs';

type DirNode = { readonly kind: 'dir'; readonly children: Map<string, Node> };
type FileNode = { readonly kind: 'file'; bytes: Uint8Array };
type Node = DirNode | FileNode;

function makeFileHandle(parent: DirNode, name: string): OpfsFileHandle {
  return {
    createWritable() {
      let buf = new Uint8Array(0);
      return Promise.resolve({
        write(data: Uint8Array) {
          assert.nonNegativeInteger(
            data.byteLength,
            'memory OPFS write byte length must be a nonnegative integer'
          );
          buf = data.slice();
          return Promise.resolve();
        },
        close() {
          parent.children.set(name, { kind: 'file', bytes: buf });
          return Promise.resolve();
        },
      });
    },
    getFile() {
      const node = parent.children.get(name);
      if (node?.kind !== 'file') {
        return Promise.reject(notFoundError(name));
      }
      assert.nonNegativeInteger(
        node.bytes.byteLength,
        'memory OPFS file byte length must be a nonnegative integer'
      );
      const ab = new ArrayBuffer(node.bytes.byteLength);
      new Uint8Array(ab, 0, ab.byteLength).set(node.bytes);
      return Promise.resolve({
        arrayBuffer: () => Promise.resolve(ab),
        type: 'application/octet-stream',
        size: node.bytes.byteLength,
      });
    },
  };
}

function makeDirHandle(node: DirNode): OpfsDirHandle {
  return {
    getFileHandle(name, options) {
      const existing = node.children.get(name);
      if (existing?.kind === 'file') {
        return Promise.resolve(makeFileHandle(node, name));
      }
      if (options?.create === true) {
        node.children.set(name, { kind: 'file', bytes: new Uint8Array() });
        return Promise.resolve(makeFileHandle(node, name));
      }
      return Promise.reject(notFoundError(name));
    },
    getDirectoryHandle(name, options) {
      const existing = node.children.get(name);
      if (existing?.kind === 'dir') {
        return Promise.resolve(makeDirHandle(existing));
      }
      if (options?.create === true) {
        const child: DirNode = { kind: 'dir', children: new Map() };
        node.children.set(name, child);
        return Promise.resolve(makeDirHandle(child));
      }
      return Promise.reject(notFoundError(name));
    },
    removeEntry(name) {
      if (!node.children.has(name)) {
        return Promise.reject(notFoundError(name));
      }
      node.children.delete(name);
      return Promise.resolve();
    },
    keys() {
      const iter = node.children.keys();
      return {
        [Symbol.asyncIterator]() {
          return this;
        },
        next: () => Promise.resolve(iter.next()),
      };
    },
  };
}

export function createMemoryOpfsRoot(): OpfsDirHandle {
  return makeDirHandle({ kind: 'dir', children: new Map() });
}
