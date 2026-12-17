/*
 * Key names are mapped to Linux input keycodes. The table intentionally covers
 * the common xdotool-style names and US-layout printable keys; it is not meant
 * to replace a keyboard layout engine.
 */

const CHAR_KEYS = {
  a: 30, b: 48, c: 46, d: 32, e: 18, f: 33, g: 34, h: 35, i: 23, j: 36,
  k: 37, l: 38, m: 50, n: 49, o: 24, p: 25, q: 16, r: 19, s: 31, t: 20,
  u: 22, v: 47, w: 17, x: 45, y: 21, z: 44,
  '1': 2, '2': 3, '3': 4, '4': 5, '5': 6, '6': 7, '7': 8, '8': 9, '9': 10,
  '0': 11,
  '-': 12, '=': 13, '[': 26, ']': 27, ';': 39, "'": 40, '`': 41, '\\': 43,
  ',': 51, '.': 52, '/': 53,
}

const SHIFTED_CHAR_KEYS = {
  '!': 2, '@': 3, '#': 4, '$': 5, '%': 6, '^': 7, '&': 8, '*': 9,
  '(': 10, ')': 11, '_': 12, '{': 26, '}': 27, '|': 43, ':': 39, '"': 40,
  '~': 41, '<': 51, '>': 52, '?': 53,
}

const NAMED_KEYS = {
  esc: 1, escape: 1,
  minus: 12, equal: 13,
  backspace: 14, bksp: 14,
  tab: 15,
  enter: 28, return: 28,
  leftctrl: 29, lctrl: 29, ctrl: 29, control: 29,
  semicolon: 39, apostrophe: 40, quote: 40, grave: 41, backquote: 41,
  leftshift: 42, lshift: 42, shift: 42,
  backslash: 43,
  rightshift: 54, rshift: 54,
  leftalt: 56, lalt: 56, alt: 56,
  space: 57,
  capslock: 58, caps: 58,
  f1: 59, f2: 60, f3: 61, f4: 62, f5: 63, f6: 64,
  f7: 65, f8: 66, f9: 67, f10: 68,
  numlock: 69,
  scrolllock: 70,
  f11: 87, f12: 88,
  rightctrl: 97, rctrl: 97,
  rightalt: 100, ralt: 100, altgr: 100,
  home: 102,
  up: 103,
  pageup: 104, pgup: 104, prior: 104,
  left: 105,
  right: 106,
  end: 107,
  down: 108,
  pagedown: 109, pgdn: 109, next: 109,
  insert: 110, ins: 110,
  delete: 111, del: 111,
  mute: 113,
  volumedown: 114,
  volumeup: 115,
  power: 116,
  pause: 119,
  print: 99, printscreen: 99, sysrq: 99,
  leftmeta: 125, lmeta: 125, super: 125, meta: 125, win: 125, windows: 125,
  rightmeta: 126, rmeta: 126,
  compose: 127,
  menu: 139, contextmenu: 139,
  sleep: 142,
  wakeup: 143,
  less: 51, greater: 52, question: 53,
  bar: 43, colon: 39, quotedbl: 40, asciitilde: 41,
  plus: 13, exclam: 2, at: 3, numbersign: 4, dollar: 5, percent: 6,
  asciicircum: 7, ampersand: 8, asterisk: 9, parenleft: 10, parenright: 11,
  underscore: 12, braceleft: 26, braceright: 27,
}

const MODIFIER_ALIASES = {
  ctrl: 29, control: 29, leftctrl: 29, lctrl: 29,
  shift: 42, leftshift: 42, lshift: 42,
  alt: 56, leftalt: 56, lalt: 56,
  super: 125, meta: 125, win: 125, windows: 125, leftmeta: 125, lmeta: 125,
  rightctrl: 97, rctrl: 97,
  rightshift: 54, rshift: 54,
  rightalt: 100, ralt: 100, altgr: 100,
  rightmeta: 126, rmeta: 126,
}

function normalizeName(token) {
  return token.trim().toLowerCase().replace(/[\s_-]+/g, '')
}

function resolveToken(token) {
  const trimmed = token.trim()
  if (trimmed.length === 1) {
    if (/[A-Z]/.test(trimmed)) {
      return { keyCode: CHAR_KEYS[trimmed.toLowerCase()], addShift: true }
    }
    if (Object.hasOwn(CHAR_KEYS, trimmed)) {
      return { keyCode: CHAR_KEYS[trimmed], addShift: false }
    }
    if (Object.hasOwn(SHIFTED_CHAR_KEYS, trimmed)) {
      return { keyCode: SHIFTED_CHAR_KEYS[trimmed], addShift: true }
    }
  }

  const normalized = normalizeName(trimmed)
  if (Object.hasOwn(NAMED_KEYS, normalized)) {
    const keyCode = NAMED_KEYS[normalized]
    // The shifted-symbol aliases are named in the same table so their names
    // can be used from xdotool-style descriptions.
    const shiftedNames = new Set([
      'plus', 'exclam', 'at', 'numbersign', 'dollar', 'percent',
      'asciicircum', 'ampersand', 'asterisk', 'parenleft', 'parenright',
      'underscore', 'braceleft', 'braceright', 'less', 'greater', 'question',
      'bar', 'colon', 'quotedbl', 'asciitilde',
    ])
    return { keyCode, addShift: shiftedNames.has(normalized) }
  }

  return null
}

/**
 * Parse one xdotool-style key combination such as "ctrl+l", "Return", or
 * "ctrl+shift+s". Multiple non-modifier keys are not supported.
 */
export function parseKeyCombination(input) {
  if (typeof input !== 'string' || input.trim() === '') {
    throw new Error('key must be a non-empty string')
  }

  const tokens = input.split('+').map((part) => part.trim())
  if (tokens.some((part) => part === '')) {
    throw new Error(`invalid key combination: ${JSON.stringify(input)}`)
  }

  const resolved = tokens.map((token) => ({ token, value: resolveToken(token) }))
  const missing = resolved.find((entry) => entry.value === null)
  if (missing !== undefined) {
    throw new Error(`unsupported key name: ${JSON.stringify(missing.token)}`)
  }

  const modifiers = []
  for (const entry of resolved.slice(0, -1)) {
    const normalized = normalizeName(entry.token)
    if (!Object.hasOwn(MODIFIER_ALIASES, normalized)) {
      throw new Error(`only modifier keys may precede the final key: ${JSON.stringify(entry.token)}`)
    }
    const code = MODIFIER_ALIASES[normalized]
    if (!modifiers.includes(code)) modifiers.push(code)
  }

  const last = resolved[resolved.length - 1].value
  if (last.addShift) {
    const shiftCode = 42
    if (!modifiers.includes(shiftCode)) modifiers.push(shiftCode)
  }

  return {
    modifierCodes: modifiers,
    keyCode: last.keyCode,
  }
}

/**
 * Convert a parsed combination to ydotool key arguments.
 */
export function keyArguments(combination) {
  const args = []
  for (const code of combination.modifierCodes) args.push(`${code}:1`)
  args.push(`${combination.keyCode}:1`, `${combination.keyCode}:0`)
  for (const code of [...combination.modifierCodes].reverse()) args.push(`${code}:0`)
  return args
}
