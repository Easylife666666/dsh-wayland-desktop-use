import { execFile } from 'node:child_process'
import { accessSync, constants } from 'node:fs'
import path from 'node:path'

const MAX_OUTPUT_BYTES = 256 * 1024 * 1024

export function findExecutable(bin) {
  const dirs = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean)
  for (const dir of dirs) {
    const candidate = path.join(dir, bin)
    try {
      accessSync(candidate, constants.X_OK)
      return candidate
    } catch {
      // Keep searching the remaining PATH entries.
    }
  }
  return ''
}

export function requireExecutable(bin, hint = '') {
  const found = findExecutable(bin)
  if (found === '') {
    const suffix = hint === '' ? '' : ` (${hint})`
    throw new Error(`${bin} was not found on PATH${suffix}`)
  }
  return found
}

export function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * Run one executable without a shell. Unlike the X11 plugin this runner does
 * not inject DISPLAY: Wayland capture and ydotool must inherit the process's
 * real session environment.
 */
export function runFile(bin, args, {
  signal,
  timeoutMs = 30000,
  binary = false,
  env,
} = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('operation cancelled'))
      return
    }

    const child = execFile(bin, args, {
      encoding: binary ? 'buffer' : 'utf8',
      env: { ...process.env, ...(env ?? {}) },
      maxBuffer: MAX_OUTPUT_BYTES,
      timeout: timeoutMs,
    }, (error, stdout, stderr) => {
      signal?.removeEventListener('abort', onAbort)
      if (error !== null) {
        const detail = binary
          ? Buffer.from(stderr ?? []).toString('utf8').trim()
          : String(stderr ?? '').trim()
        const reason = error.killed === true && error.signal != null
          ? `timed out or killed (${error.signal})`
          : (detail || error.message)
        reject(new Error(`${path.basename(bin)} failed: ${reason}`))
        return
      }
      resolve({ stdout, stderr })
    })

    const onAbort = () => { child.kill('SIGKILL') }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}
