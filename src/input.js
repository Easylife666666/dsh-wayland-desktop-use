import { delay, requireExecutable, runFile } from './process.js'
import { keyArguments, parseKeyCombination } from './keys.js'

const YDOTOOL_HINT = 'install ydotool and ensure it is on PATH'
const HOME_DELAY_MS = 100
const CLICK_DELAY_MS = 80
const DRAG_STEP_DELAY_MS = 12
const MOVE_TIMEOUT_MS = 10000

const BUTTONS = {
  1: { click: '0xC0', down: '0x40', up: '0x80' },
  2: { click: '0xC2', down: '0x42', up: '0x82' },
  3: { click: '0xC1', down: '0x41', up: '0x81' },
}

function requireYdotool() {
  return requireExecutable('ydotool', YDOTOOL_HINT)
}

async function ydotool(args, { signal, timeoutMs = MOVE_TIMEOUT_MS } = {}) {
  const bin = requireYdotool()
  await runFile(bin, args, { signal, timeoutMs })
}

async function homePointer(signal) {
  // ydotool's own absolute mode does not compose correctly under KWin. Sending
  // the edge clamp and the target as separate invocations is reliable.
  await ydotool(['mousemove', '--', '-2147483648', '-2147483648'], { signal })
  await delay(HOME_DELAY_MS)
}

/**
 * Move to absolute screen coordinates by first clamping to the top-left edge
 * and then making a relative move. This intentionally does not use
 * `ydotool mousemove --absolute`.
 */
export async function movePointerTo(x, y, signal) {
  await homePointer(signal)
  await ydotool(['mousemove', '-x', String(x), '-y', String(y)], { signal })
  await delay(20)
}

function buttonCodes(button) {
  const codes = BUTTONS[button]
  if (codes === undefined) throw new Error('button must be 1, 2, or 3')
  return codes
}

export async function clickAt(x, y, button, clicks, signal) {
  const codes = buttonCodes(button)
  await movePointerTo(x, y, signal)
  for (let index = 0; index < clicks; index++) {
    await ydotool(['click', codes.click], { signal })
    if (index + 1 < clicks) await delay(CLICK_DELAY_MS)
  }
  await delay(20)
}

export async function dragPointer(x1, y1, x2, y2, button, steps, signal) {
  const codes = buttonCodes(button)
  let pressed = false
  let failure = null

  try {
    await movePointerTo(x1, y1, signal)
    pressed = true
    await ydotool(['click', codes.down], { signal })

    const totalDx = x2 - x1
    const totalDy = y2 - y1
    let previousDx = 0
    let previousDy = 0

    for (let index = 1; index <= steps; index++) {
      const currentDx = Math.round((totalDx * index) / steps)
      const currentDy = Math.round((totalDy * index) / steps)
      const stepDx = currentDx - previousDx
      const stepDy = currentDy - previousDy
      previousDx = currentDx
      previousDy = currentDy

      if (stepDx !== 0 || stepDy !== 0) {
        await ydotool(['mousemove', '-x', String(stepDx), '-y', String(stepDy)], { signal })
      }
      if (index < steps) await delay(DRAG_STEP_DELAY_MS)
    }
  } catch (cause) {
    failure = cause
  }

  if (pressed) {
    try {
      // Do not pass the possibly-aborted signal to the release path.
      await ydotool(['click', codes.up], { timeoutMs: 5000 })
    } catch (cause) {
      if (failure === null) failure = cause
    }
  }

  if (failure !== null) throw failure
}

export async function typeText(text, signal) {
  if (text.length === 0) return
  const timeoutMs = Math.min(120000, Math.max(30000, text.length * 60 + 5000))
  await ydotool([
    'type',
    '--key-delay', '20',
    '--key-hold', '20',
    '--escape=0',
    '--',
    text,
  ], { signal, timeoutMs })
}

export async function pressKey(name, signal) {
  const combination = parseKeyCombination(name)
  await ydotool([
    'key',
    '--key-delay=20',
    ...keyArguments(combination),
  ], { signal })
}

export async function scrollPointer(direction, amount, signal) {
  const signedAmount = direction === 'up' ? amount : -amount
  await ydotool([
    'mousemove',
    '--wheel',
    '-x', '0',
    '-y', String(signedAmount),
  ], { signal })
}
