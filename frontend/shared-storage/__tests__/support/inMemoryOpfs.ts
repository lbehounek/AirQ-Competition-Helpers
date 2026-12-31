/**
 * In-memory stand-in for the browser's Origin Private File System, at the level
 * of `FileSystemDirectoryHandle`.
 *
 * The repository's other in-memory storage doubles replace the whole
 * `StorageInterface`; this one sits BELOW `OPFSStorage`, so the real
 * implementation runs, including how it interprets the browser's errors.
 *
 * It models the parts of the specification that matter to reading and writing:
 * - `getFileHandle({ create: true })` creates an empty file immediately;
 * - written data becomes visible only at `close()` (a swap, not in place);
 * - a missing entry raises `NotFoundError`, an entry of the other kind
 *   `TypeMismatchError`.
 */

type Node = MemoryDirectory | MemoryFile;

class MemoryFile {
  readonly kind = 'file';
  content: Blob = new Blob([]);
  /** When set, `getFile()` rejects with it: the file exists but cannot be read. */
  readError: Error | null = null;
  /**
   * This many reads of the content fail as in Chromium while another tab swaps it: the file
   * is there and opens, and its content is gone. `Infinity` for a swap that never ends.
   */
  swapsLeft = 0;

  async getFile(): Promise<Blob> {
    if (this.readError) throw this.readError;
    if (this.swapsLeft > 0) {
      this.swapsLeft--;
      const gone = async () => { throw domError('NotFoundError', 'The file changed while it was being read'); };
      return Object.assign(new Blob([]), { text: gone, arrayBuffer: gone });
    }
    return this.content;
  }

  async createWritable() {
    const parts: BlobPart[] = [];
    return {
      write: async (part: BlobPart) => { parts.push(part); },
      close: async () => { this.content = new Blob(parts); },
      abort: async () => {},
    };
  }
}

const domError = (name: string, message: string) => new DOMException(message, name);

export class MemoryDirectory {
  readonly kind = 'directory';
  readonly children = new Map<string, Node>();
  /** When set, listing rejects with it. */
  listError: Error | null = null;
  readonly name: string;

  constructor(name = '') {
    this.name = name;
  }

  private child<K extends Node['kind']>(name: string, kind: K, create: () => Node, options?: { create?: boolean }) {
    let node = this.children.get(name);
    if (!node) {
      if (!options?.create) throw domError('NotFoundError', `No entry named ${name}`);
      node = create();
      this.children.set(name, node);
    }
    if (node.kind !== kind) throw domError('TypeMismatchError', `${name} is a ${node.kind}`);
    return node as Extract<Node, { kind: K }>;
  }

  async getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<MemoryDirectory> {
    return this.child(name, 'directory', () => new MemoryDirectory(name), options);
  }

  async getFileHandle(name: string, options?: { create?: boolean }): Promise<MemoryFile> {
    return this.child(name, 'file', () => new MemoryFile(), options);
  }

  async removeEntry(name: string): Promise<void> {
    if (!this.children.delete(name)) throw domError('NotFoundError', `No entry named ${name}`);
  }

  async *entries(): AsyncGenerator<[string, Node]> {
    if (this.listError) throw this.listError;
    yield* [...this.children.entries()];
  }

  /** Test helper: put raw text into a file, creating the directories on the way. */
  async putText(path: string, text: string): Promise<MemoryFile> {
    const parts = path.split('/');
    const fileName = parts.pop()!;
    let dir: MemoryDirectory = this;
    for (const part of parts) dir = await dir.getDirectoryHandle(part, { create: true });
    const file = await dir.getFileHandle(fileName, { create: true });
    file.content = new Blob([text]);
    return file;
  }

  /** Test helper: the raw text of a file, or null when it does not exist. */
  async text(path: string): Promise<string | null> {
    const parts = path.split('/');
    const fileName = parts.pop()!;
    try {
      let dir: MemoryDirectory = this;
      for (const part of parts) dir = await dir.getDirectoryHandle(part);
      return await (await dir.getFileHandle(fileName)).content.text();
    } catch {
      return null;
    }
  }
}

/**
 * Make `navigator.storage` serve this file system, in a browser that can write files
 * (`canWrite: false`: Safari before 26). Returns a function that undoes it.
 */
export function installOpfs(getDirectory: () => Promise<MemoryDirectory>, { canWrite = true } = {}): () => void {
  const original = Object.getOwnPropertyDescriptor(navigator, 'storage');
  const handleClass = Object.getOwnPropertyDescriptor(globalThis, 'FileSystemFileHandle');
  Object.defineProperty(globalThis, 'FileSystemFileHandle', {
    configurable: true, writable: true, value: canWrite ? class { createWritable() {} } : class {},
  });
  Object.defineProperty(navigator, 'storage', {
    configurable: true,
    value: { getDirectory, estimate: async () => ({ usage: 0, quota: 1 }) },
  });
  return () => {
    if (original) Object.defineProperty(navigator, 'storage', original);
    else Reflect.deleteProperty(navigator, 'storage');
    if (handleClass) Object.defineProperty(globalThis, 'FileSystemFileHandle', handleClass);
    else Reflect.deleteProperty(globalThis, 'FileSystemFileHandle');
  };
}
