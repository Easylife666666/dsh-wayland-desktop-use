import { findExecutable, runFile } from './process.js'

const KWINT = 'org.kde.KWin'
const INPUT_DEVICE_INTERFACE = 'org.kde.KWin.InputDevice'
const YDOTOOL_DEVICE_NAME = 'ydotoold virtual device'
const DEVICE_PATH_PATTERN = /\/org\/kde\/KWin\/InputDevice\/[A-Za-z0-9_]+/g

function unsupported(reason) {
  return {
    state: 'unsupported',
    device: '',
    canChange: false,
    error: reason,
  }
}

function unknown(reason) {
  return {
    state: 'unknown',
    device: YDOTOOL_DEVICE_NAME,
    canChange: false,
    error: reason,
  }
}

function requireBusctl() {
  const busctl = findExecutable('busctl')
  if (busctl === '') {
    throw new Error('busctl was not found on PATH')
  }
  return busctl
}

function parseStringProperty(output) {
  const trimmed = String(output).trim()
  const match = /^s\s+("(?:\\.|[^"\\])*")$/.exec(trimmed)
  if (match !== null) {
    try {
      return JSON.parse(match[1])
    } catch {
      return trimmed
    }
  }
  return trimmed.replace(/^s\s+/, '')
}

function parseBoolProperty(output) {
  const match = /^b\s+(true|false)$/.exec(String(output).trim())
  if (match === null) {
    throw new Error(`unexpected KWin boolean property output: ${JSON.stringify(String(output).trim())}`)
  }
  return match[1] === 'true'
}

async function findYdotoolDevicePath(busctl, signal) {
  const { stdout } = await runFile(busctl, ['--user', 'tree', KWINT], {
    signal,
    timeoutMs: 10000,
  })
  const paths = [...new Set(String(stdout).match(DEVICE_PATH_PATTERN) ?? [])]

  for (const devicePath of paths) {
    const { stdout: nameOutput } = await runFile(busctl, [
      '--user', 'get-property', KWINT, devicePath, INPUT_DEVICE_INTERFACE, 'name',
    ], { signal, timeoutMs: 10000 })
    if (parseStringProperty(nameOutput) === YDOTOOL_DEVICE_NAME) {
      return devicePath
    }
  }
  return ''
}

async function readState(busctl, devicePath, signal) {
  const { stdout: adaptiveOutput } = await runFile(busctl, [
    '--user', 'get-property', KWINT, devicePath, INPUT_DEVICE_INTERFACE,
    'pointerAccelerationProfileAdaptive',
  ], { signal, timeoutMs: 10000 })
  const { stdout: flatOutput } = await runFile(busctl, [
    '--user', 'get-property', KWINT, devicePath, INPUT_DEVICE_INTERFACE,
    'pointerAccelerationProfileFlat',
  ], { signal, timeoutMs: 10000 })

  const adaptive = parseBoolProperty(adaptiveOutput)
  const flat = parseBoolProperty(flatOutput)
  // libinput defaults to adaptive when both profiles are enabled.
  const state = flat && !adaptive ? 'flat' : adaptive ? 'adaptive' : 'unknown'
  return { adaptive, flat, state }
}

/**
 * Read the KWin pointer acceleration profile for the ydotool virtual device.
 * This is read-only; it never changes the user's KDE configuration.
 */
export async function queryPointerAcceleration(signal) {
  let busctl
  try {
    busctl = requireBusctl()
  } catch (cause) {
    return unsupported(cause instanceof Error ? cause.message : String(cause))
  }

  let devicePath
  try {
    devicePath = await findYdotoolDevicePath(busctl, signal)
  } catch (cause) {
    return unsupported(cause instanceof Error ? cause.message : String(cause))
  }

  if (devicePath === '') {
    return unknown('the ydotoold virtual device was not found in KWin; is ydotoold running?')
  }

  try {
    const { state } = await readState(busctl, devicePath, signal)
    return {
      state,
      device: YDOTOOL_DEVICE_NAME,
      canChange: true,
      error: '',
    }
  } catch (cause) {
    return {
      state: 'unknown',
      device: YDOTOOL_DEVICE_NAME,
      canChange: true,
      error: cause instanceof Error ? cause.message : String(cause),
    }
  }
}

async function setProperty(busctl, args, signal) {
  await runFile(busctl, ['--user', 'set-property', KWINT, ...args], {
    signal,
    timeoutMs: 10000,
  })
}

/**
 * Change the KWin acceleration profile for the synthetic ydotool device.
 * The caller must obtain explicit user consent before invoking this operation.
 */
export async function setPointerAcceleration(profile, signal) {
  if (profile !== 'flat' && profile !== 'adaptive') {
    throw new Error('profile must be "flat" or "adaptive"')
  }

  const before = await queryPointerAcceleration(signal)
  if (!before.canChange) {
    throw new Error(before.error || 'the KWin pointer acceleration setting cannot be changed')
  }
  if (before.state === profile) {
    return {
      device: before.device,
      before: before.state,
      after: before.state,
      changed: false,
    }
  }

  const busctl = requireBusctl()
  const devicePath = await findYdotoolDevicePath(busctl, signal)
  if (devicePath === '') {
    throw new Error('the ydotoold virtual device was not found in KWin')
  }

  // Enable the desired profile before disabling the other one, so at least one
  // profile stays enabled throughout the change.
  if (profile === 'flat') {
    await setProperty(busctl, [
      devicePath, INPUT_DEVICE_INTERFACE, 'pointerAccelerationProfileFlat', 'b', 'true',
    ], signal)
    await setProperty(busctl, [
      devicePath, INPUT_DEVICE_INTERFACE, 'pointerAccelerationProfileAdaptive', 'b', 'false',
    ], signal)
  } else {
    await setProperty(busctl, [
      devicePath, INPUT_DEVICE_INTERFACE, 'pointerAccelerationProfileAdaptive', 'b', 'true',
    ], signal)
    await setProperty(busctl, [
      devicePath, INPUT_DEVICE_INTERFACE, 'pointerAccelerationProfileFlat', 'b', 'false',
    ], signal)
  }

  const after = await queryPointerAcceleration(signal)
  if (after.state !== profile) {
    throw new Error(`KWin did not accept the requested ${profile} profile (now: ${after.state})`)
  }

  return {
    device: before.device,
    before: before.state,
    after: after.state,
    changed: true,
  }
}
