import zlib from 'node:zlib'

// The pixels of a screenshot (a PNG as the browser writes it: 8 bits a channel, not interlaced),
// for the tests that must see what is really drawn: [red, green, blue] at a point.
export function pixels(png: Buffer) {
  if (png.length < 33 || png.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG')
  let p = 8, w = 0, h = 0, depth = 0, kind = 0
  const data: Buffer[] = []
  while (p + 12 <= png.length) {
    const len = png.readUInt32BE(p), name = png.toString('latin1', p + 4, p + 8), body = png.subarray(p + 8, p + 8 + len)
    if (name === 'IHDR') { w = body.readUInt32BE(0); h = body.readUInt32BE(4); depth = body[8]; kind = body[9] }
    if (name === 'IDAT') data.push(body)
    p += 12 + len
  }
  const n = kind === 6 ? 4 : kind === 2 ? 3 : 0
  if (!n || depth !== 8) throw new Error('PNG kind ' + kind + '/' + depth + ' not read here')
  const raw = zlib.inflateSync(Buffer.concat(data)), line = w * n, px = Buffer.alloc(line * h)
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (line + 1)]
    for (let x = 0; x < line; x++) {
      const a = x >= n ? px[y * line + x - n] : 0, b = y ? px[(y - 1) * line + x] : 0, c = x >= n && y ? px[(y - 1) * line + x - n] : 0
      let v = raw[y * (line + 1) + 1 + x]
      if (filter === 1) v += a
      else if (filter === 2) v += b
      else if (filter === 3) v += (a + b) >> 1
      else if (filter === 4) { const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c }
      px[y * line + x] = v & 255
    }
  }
  return { width: w, height: h, at: (x: number, y: number): [number, number, number] => { const i = Math.round(y) * line + Math.round(x) * n; return [px[i], px[i + 1], px[i + 2]] } }
}
/** What colour a point is, in words, for the pictures of the tests (pure red, green, blue bands). */
export const colour = ([r, g, b]: [number, number, number]) => r > 200 && g < 70 && b < 70 ? 'red' : b > 200 && r < 70 && g < 70 ? 'blue' : g > 150 && r < 90 && b < 90 ? 'green' : 'other(' + r + ',' + g + ',' + b + ')'
