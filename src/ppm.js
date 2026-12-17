const ASCII_WHITESPACE = new Set([0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x20])

function skipWhitespaceAndComments(buffer, position) {
  let offset = position
  while (offset < buffer.length) {
    const byte = buffer[offset]
    if (byte === 0x23) {
      while (offset < buffer.length && buffer[offset] !== 0x0a) offset++
      continue
    }
    if (ASCII_WHITESPACE.has(byte)) {
      offset++
      continue
    }
    break
  }
  return offset
}

function readToken(buffer, position) {
  let offset = skipWhitespaceAndComments(buffer, position)
  const start = offset
  while (offset < buffer.length) {
    const byte = buffer[offset]
    if (byte === 0x23 || ASCII_WHITESPACE.has(byte)) break
    offset++
  }
  return { token: buffer.subarray(start, offset).toString('ascii'), offset }
}

function parsePositiveInteger(token, field) {
  if (!/^\d+$/.test(token)) {
    throw new Error(`invalid PPM ${field}: ${JSON.stringify(token)}`)
  }
  const value = Number(token)
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`invalid PPM ${field}: ${JSON.stringify(token)}`)
  }
  return value
}

/**
 * Parse the binary PPM (P6) produced by drmtap-screenshot.
 */
export function parsePpm(buffer) {
  if (!Buffer.isBuffer(buffer)) {
    throw new Error('PPM data must be a Buffer')
  }

  let offset = 0
  const magic = readToken(buffer, offset)
  offset = magic.offset
  if (magic.token !== 'P6') {
    throw new Error(`unsupported PPM magic: ${JSON.stringify(magic.token)}`)
  }

  const widthToken = readToken(buffer, offset)
  offset = widthToken.offset
  const width = parsePositiveInteger(widthToken.token, 'width')

  const heightToken = readToken(buffer, offset)
  offset = heightToken.offset
  const height = parsePositiveInteger(heightToken.token, 'height')

  const maxvalToken = readToken(buffer, offset)
  offset = maxvalToken.offset
  if (maxvalToken.token !== '255') {
    throw new Error(`unsupported PPM maxval: ${JSON.stringify(maxvalToken.token)}`)
  }

  // PPM requires exactly one whitespace byte after maxval. Accept CRLF as the
  // header terminator as well, but never skip arbitrary bytes because the first
  // pixel could begin with a whitespace value.
  if (offset >= buffer.length || !ASCII_WHITESPACE.has(buffer[offset])) {
    throw new Error('PPM header has no whitespace after maxval')
  }
  if (buffer[offset] === 0x0d && buffer[offset + 1] === 0x0a) {
    offset += 2
  } else {
    offset += 1
  }

  const expectedBytes = width * height * 3
  if (!Number.isSafeInteger(expectedBytes)) {
    throw new Error('PPM dimensions are too large')
  }
  const pixelBytes = buffer.length - offset
  if (pixelBytes !== expectedBytes) {
    throw new Error(`PPM pixel byte count is ${pixelBytes}, expected ${expectedBytes}`)
  }

  return {
    width,
    height,
    data: buffer.subarray(offset),
  }
}
