/** Encoding named in the XML declaration, or null. */
const declaredEncoding = (bytes: Uint8Array): string | null =>
  /^\s*<\?xml[^>]*\sencoding\s*=\s*["']([\w.:-]+)["']/.exec(new TextDecoder('latin1').decode(bytes.subarray(0, 200)))?.[1] ?? null

/**
 * The text of an XML file. `file.text()` always reads UTF-8, so the names in a
 * file saved as windows-1250 lost their Czech letters, on the map and for good
 * in the exported KML. UTF-8 is tried first and strictly: text in another
 * encoding is not valid UTF-8, while files that are UTF-8 but declare something
 * else do exist and must keep working. Rejects only when the file cannot be read.
 */
export async function readXmlText(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    try {
      const utf16 = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : null
      return new TextDecoder(utf16 ?? declaredEncoding(bytes) ?? 'utf-8').decode(bytes)
    } catch {
      // An encoding this browser does not know. The course itself is plain ASCII.
      return new TextDecoder().decode(bytes)
    }
  }
}
