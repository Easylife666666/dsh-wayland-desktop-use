import { queryPointerAcceleration } from './acceleration.js'
import { captureFrame } from './capture.js'
import { findExecutable, runFile } from './process.js'

function errorText(cause) {
  return cause instanceof Error ? cause.message : String(cause)
}

export function isWaylandSession(env = process.env) {
  const sessionType = env.XDG_SESSION_TYPE ?? ''
  const waylandDisplay = env.WAYLAND_DISPLAY ?? ''
  return sessionType === 'wayland' || (sessionType === '' && waylandDisplay !== '')
}

export function assertWaylandSession() {
  if (!isWaylandSession()) {
    const sessionType = process.env.XDG_SESSION_TYPE ?? ''
    throw new Error(
      `this is the Wayland desktop plugin, but the current session is ${sessionType || 'unknown'}; use the X11 plugin in an X11 session`,
    )
  }
}

async function readGroups(signal) {
  const id = findExecutable('id')
  if (id === '') return ''
  try {
    const { stdout } = await runFile(id, ['-nG'], { signal, timeoutMs: 5000 })
    return String(stdout).trim()
  } catch {
    return ''
  }
}

export async function environmentInfo(ctx, signal) {
  const sessionType = process.env.XDG_SESSION_TYPE ?? ''
  const waylandDisplay = process.env.WAYLAND_DISPLAY ?? ''
  const display = process.env.DISPLAY ?? ''
  const isWayland = isWaylandSession()

  const screenshotCli = findExecutable('drmtap-screenshot')
  const ydotool = findExecutable('ydotool')
  const ffmpeg = findExecutable('ffmpeg')
  const errors = []

  if (!isWayland) {
    errors.push(`expected a Wayland session (XDG_SESSION_TYPE=${sessionType || 'unset'}, WAYLAND_DISPLAY=${waylandDisplay || 'unset'})`)
  }
  if (screenshotCli === '') {
    errors.push('drmtap-screenshot not found on PATH; install the drmtap-screenshot CLI first')
  }
  if (ydotool === '') {
    errors.push('ydotool not found on PATH; install ydotool first')
  }
  if (ffmpeg === '') {
    errors.push('ffmpeg not found on PATH; install ffmpeg first')
  }

  let screenWidth = 0
  let screenHeight = 0
  if (screenshotCli !== '') {
    try {
      const frame = await captureFrame(signal)
      screenWidth = frame.width
      screenHeight = frame.height
    } catch (cause) {
      errors.push(errorText(cause))
    }
  }

  let ydotoolSocket = false
  if (ydotool !== '') {
    try {
      await runFile(ydotool, ['debug'], { signal, timeoutMs: 10000 })
      ydotoolSocket = true
    } catch (cause) {
      errors.push(`ydotool daemon is not usable: ${errorText(cause)}`)
    }
  }

  const groups = await readGroups(signal)
  const pointerAcceleration = await queryPointerAcceleration(signal)

  const ok = isWayland
    && screenshotCli !== ''
    && ydotool !== ''
    && ffmpeg !== ''
    && screenWidth > 0
    && screenHeight > 0
    && ydotoolSocket

  return {
    ok,
    sessionType,
    waylandDisplay,
    display,
    ffmpeg,
    ydotool,
    screenshotCli,
    ydotoolSocket,
    groups,
    screenWidth,
    screenHeight,
    provider: ctx.computerUse.providerName ?? '',
    pointerAcceleration,
    error: errors.join('; '),
  }
}
