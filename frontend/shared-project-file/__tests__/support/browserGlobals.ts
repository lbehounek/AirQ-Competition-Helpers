// The two things of a browser the storage of the Windows app needs and Node lacks.
// Everything else (Blob, File, streams) is Node's own real implementation.

/** Only what `ElectronStorage.savePhotoFile` uses. */
class FileReaderStandIn {
  result: string | null = null;
  onload: (() => void) | null = null;
  onerror: ((error: unknown) => void) | null = null;

  readAsDataURL(blob: Blob): void {
    blob.arrayBuffer().then(
      (bytes) => {
        this.result = `data:${blob.type};base64,${Buffer.from(bytes).toString('base64')}`;
        this.onload?.();
      },
      (error: unknown) => this.onerror?.(error),
    );
  }
}

Object.assign(globalThis, { window: globalThis, FileReader: FileReaderStandIn });
