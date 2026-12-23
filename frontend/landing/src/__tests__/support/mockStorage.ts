import type {
  DirectoryHandle,
  ReadJSONResult,
  SafeReadStorage,
  StorageHandles,
} from '@airq/shared-storage'

export type MockDir = DirectoryHandle & { children: Map<string, MockDir>; files: Map<string, unknown> }

function makeMockDir(path: string): MockDir {
  return {
    path,
    children: new Map(),
    files: new Map(),
  } as MockDir
}

/** In-memory `SafeReadStorage`; `root` exposes the tree for assertions. */
export function createMockStorage(): {
  storage: SafeReadStorage
  handles: StorageHandles
  root: MockDir
} {
  const root = makeMockDir('root')
  const sessions = makeMockDir('root/sessions')

  const handles: StorageHandles = { root, sessions }

  const storage: SafeReadStorage = {
    async init() {
      return handles
    },
    async ensureSessionDirs(sessionId: string) {
      const dir = makeMockDir(`root/sessions/${sessionId}`)
      const photos = makeMockDir(`root/sessions/${sessionId}/photos`)
      return { dir, photos }
    },
    async writeJSON(dir: DirectoryHandle, name: string, data: unknown) {
      ;(dir as MockDir).files.set(name, data)
    },
    async readJSON<T>(dir: DirectoryHandle, name: string): Promise<T | null> {
      const v = (dir as MockDir).files.get(name)
      return v === undefined ? null : (v as T)
    },
    // The double never holds damaged files, so a file is either there or missing.
    async readJSONResult<T>(dir: DirectoryHandle, name: string): Promise<ReadJSONResult<T>> {
      const v = (dir as MockDir).files.get(name)
      return v === undefined ? { status: 'missing' } : { status: 'ok', data: v as T }
    },
    async savePhotoFile() {},
    async getPhotoBlob() {
      return new Blob()
    },
    async deletePhotoFile() {},
    // Thumbnail trio, added to StorageInterface after this branch was written
    // (shared-storage/src/photoThumbs.ts). The landing flows never touch
    // thumbs, so these only need to satisfy the interface — getPhotoThumb
    // returns null, which is the documented "regenerate from the original"
    // miss path rather than a lie about having one.
    async savePhotoThumb() {},
    async getPhotoThumb() {
      return null
    },
    async deletePhotoThumb() {},
    async clearDirectory(dir: DirectoryHandle) {
      ;(dir as MockDir).files.clear()
      ;(dir as MockDir).children.clear()
    },
    async deleteSessionDir() {},
    async getDirectoryHandle(parent: DirectoryHandle, name: string, options?: { create?: boolean }) {
      const p = parent as MockDir
      const existing = p.children.get(name)
      if (existing) return existing
      if (!options?.create) {
        // OPFS rejects with exactly this name; callers branch on it.
        throw Object.assign(new Error(`Directory not found: ${name}`), { name: 'NotFoundError' })
      }
      const child = makeMockDir(`${p.path}/${name}`)
      p.children.set(name, child)
      return child
    },
    async isAvailable() {
      return true
    },
    async getStorageEstimate() {
      return { usage: 1024, quota: 10_240 }
    },
    async listDirectory(dir: DirectoryHandle) {
      const p = dir as MockDir
      return [
        ...Array.from(p.children.keys()).map((name) => ({ name, isDirectory: true })),
        ...Array.from(p.files.keys()).map((name) => ({ name, isDirectory: false })),
      ]
    },
  }

  return { storage, handles, root }
}
