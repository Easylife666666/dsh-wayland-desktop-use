import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { keyArguments, parseKeyCombination } from '../src/keys.js'

describe('parseKeyCombination', () => {
  it('parses xdotool-style modifier combinations', () => {
    assert.deepEqual(parseKeyCombination('ctrl+l'), {
      modifierCodes: [29],
      keyCode: 38,
    })
    assert.deepEqual(parseKeyCombination('ctrl+shift+s'), {
      modifierCodes: [29, 42],
      keyCode: 31,
    })
  })

  it('accepts common special key names', () => {
    for (const name of ['Return', 'Enter', 'Escape', 'Esc', 'Tab', 'Page_Up', 'Page_Down', 'F5']) {
      const parsed = parseKeyCombination(name)
      assert.ok(parsed.keyCode > 0, name)
      assert.deepEqual(parsed.modifierCodes, [], name)
    }
  })

  it('adds shift for uppercase letters and shifted symbols', () => {
    assert.deepEqual(parseKeyCombination('A'), {
      modifierCodes: [42],
      keyCode: 30,
    })
    assert.deepEqual(parseKeyCombination('?'), {
      modifierCodes: [42],
      keyCode: 53,
    })
    assert.deepEqual(parseKeyCombination('ctrl+S'), {
      modifierCodes: [29, 42],
      keyCode: 31,
    })
  })

  it('does not duplicate shift', () => {
    assert.deepEqual(parseKeyCombination('shift+A'), {
      modifierCodes: [42],
      keyCode: 30,
    })
  })

  it('builds ydotool key events in press/release order', () => {
    const combination = parseKeyCombination('ctrl+shift+s')
    assert.deepEqual(keyArguments(combination), [
      '29:1', '42:1', '31:1', '31:0', '42:0', '29:0',
    ])
  })

  it('rejects unknown and malformed combinations', () => {
    assert.throws(() => parseKeyCombination(''), /non-empty/)
    assert.throws(() => parseKeyCombination('ctrl+not-a-key'), /unsupported key name/)
    assert.throws(() => parseKeyCombination('a+b'), /only modifier keys/)
  })
})
