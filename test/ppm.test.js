import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { parsePpm } from '../src/ppm.js'

function ppmHeader(text, pixels) {
  return Buffer.concat([Buffer.from(text, 'ascii'), Buffer.from(pixels)])
}

describe('parsePpm', () => {
  it('parses a simple P6 image', () => {
    const buffer = ppmHeader('P6\n2 1\n255\n', [1, 2, 3, 4, 5, 6])
    const parsed = parsePpm(buffer)
    assert.equal(parsed.width, 2)
    assert.equal(parsed.height, 1)
    assert.deepEqual([...parsed.data], [1, 2, 3, 4, 5, 6])
  })

  it('allows comments in the header', () => {
    const buffer = ppmHeader('P6\n# comment\n1 1\n255\n', [9, 8, 7])
    const parsed = parsePpm(buffer)
    assert.deepEqual([parsed.width, parsed.height], [1, 1])
    assert.deepEqual([...parsed.data], [9, 8, 7])
  })

  it('accepts a CRLF header terminator', () => {
    const buffer = ppmHeader('P6\r\n1 1\r\n255\r\n', [9, 8, 7])
    const parsed = parsePpm(buffer)
    assert.deepEqual([...parsed.data], [9, 8, 7])
  })

  it('rejects a truncated raster', () => {
    const buffer = ppmHeader('P6\n2 1\n255\n', [1, 2, 3, 4, 5])
    assert.throws(() => parsePpm(buffer), /pixel byte count/)
  })

  it('rejects non-P6 input', () => {
    const buffer = ppmHeader('P3\n1 1\n255\n', [0, 0, 0])
    assert.throws(() => parsePpm(buffer), /unsupported PPM magic/)
  })

  it('does not swallow a raster byte that looks like whitespace', () => {
    const buffer = ppmHeader('P6\n1 1\n255\n', [10, 10, 10])
    assert.deepEqual([...parsePpm(buffer).data], [10, 10, 10])
  })
})
