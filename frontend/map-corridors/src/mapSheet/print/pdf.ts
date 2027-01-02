// A PDF of one page that is one picture, written by hand: the format needs a catalogue, a
// page and the picture, and a JPEG goes into it as it is. A library for this would be the
// biggest part of the app.

const POINTS_PER_MM = 72 / 25.4

/**
 * The PDF with `jpeg` filling a page of exactly `pageMm`. The size of the page is what makes
 * the print true to scale: a viewer told to print at 100 % puts these millimetres on the paper.
 */
export function pdfOfJpeg(jpeg: Uint8Array, pixels: { width: number; height: number }, pageMm: { width: number; height: number }, title: string): Uint8Array {
  const width = (pageMm.width * POINTS_PER_MM).toFixed(3), height = (pageMm.height * POINTS_PER_MM).toFixed(3)
  const encoder = new TextEncoder(), parts: Uint8Array[] = [], offsets: number[] = []
  let length = 0
  const write = (part: string | Uint8Array) => { const bytes = typeof part === 'string' ? encoder.encode(part) : part; parts.push(bytes); length += bytes.length }
  const object = (body: string | (() => void)) => {
    offsets.push(length)
    write(`${offsets.length} 0 obj\n`)
    if (typeof body === 'string') write(body)
    else body()
    write('\nendobj\n')
  }
  // Only what a PDF string takes as it is; the name of a competition may hold anything.
  const safeTitle = title.normalize('NFKD').replace(/[^\x20-\x7e]/g, '').replace(/[\\()]/g, '')
  const content = `q ${width} 0 0 ${height} 0 0 cm /Map Do Q`
  // The second line tells programs that the file is not text.
  write('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n')
  object('<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >> >>')
  object('<< /Type /Pages /Kids [3 0 R] /Count 1 >>')
  object(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /XObject << /Map 4 0 R >> >> /Contents 5 0 R >>`)
  object(() => {
    write(`<< /Type /XObject /Subtype /Image /Width ${pixels.width} /Height ${pixels.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`)
    write(jpeg)
    write('\nendstream')
  })
  object(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`)
  object(`<< /Title (${safeTitle}) /Producer (AirQ Competition Helpers) >>`)
  const start = length
  write(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}`)
  write(`trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R /Info 6 0 R >>\nstartxref\n${start}\n%%EOF\n`)
  const file = new Uint8Array(length)
  let at = 0
  for (const part of parts) { file.set(part, at); at += part.length }
  return file
}
