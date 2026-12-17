import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { parsePpm } from './ppm.js'
import { requireExecutable, runFile } from './process.js'

const CAPTURE_TIMEOUT_MS = 30000
const FFMPEG_TIMEOUT_MS = 30000

function screenshotHint() {
  return 'install drmtap-screenshot and ensure it is on PATH'
}

/**
 * Capture the active display through the installed drmtap-screenshot command.
 */
export async function captureFrame(signal) {
  const cli = requireExecutable('drmtap-screenshot', screenshotHint())
  const { stdout } = await runFile(cli, [], {
    signal,
    binary: true,
    timeoutMs: CAPTURE_TIMEOUT_MS,
  })
  if (stdout.length === 0) {
    throw new Error('drmtap-screenshot produced no image data')
  }

  const parsed = parsePpm(stdout)
  return {
    width: parsed.width,
    height: parsed.height,
    data: parsed.data,
    ppm: stdout,
  }
}

function requireFfmpeg() {
  return requireExecutable('ffmpeg', 'install ffmpeg and ensure it is on PATH')
}

/**
 * Convert a captured PPM to PNG with an optional FFmpeg filter chain.
 *
 * The PPM is passed through a private temporary directory rather than through
 * stdin so normal execFile cancellation and error handling apply uniformly.
 */
export async function ppmToPng(ppmBuffer, filter, signal) {
  const ffmpeg = requireFfmpeg()
  const directory = mkdtempSync(path.join(tmpdir(), 'dsh-wayland-desktop-use-'))
  const inputPath = path.join(directory, 'frame.ppm')

  try {
    writeFileSync(inputPath, ppmBuffer)

    const args = [
      '-hide_banner',
      '-loglevel', 'error',
      '-nostdin',
      '-i', inputPath,
    ]
    if (filter !== undefined && filter !== '') {
      args.push('-vf', filter)
    }
    args.push(
      '-frames:v', '1',
      '-f', 'image2pipe',
      '-vcodec', 'png',
      'pipe:1',
    )

    const { stdout } = await runFile(ffmpeg, args, {
      signal,
      binary: true,
      timeoutMs: FFMPEG_TIMEOUT_MS,
    })
    if (stdout.length === 0) {
      throw new Error('ffmpeg produced no PNG data')
    }
    return stdout
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

export function cropFilter(region) {
  return `crop=${region.width}:${region.height}:${region.x}:${region.y}`
}

export function buildPreviewGeometry(screenWidth, screenHeight, targetX, targetY, size) {
  const cropWidth = Math.min(size, screenWidth)
  const cropHeight = Math.min(size, screenHeight)
  const cropX = Math.min(
    Math.max(0, targetX - Math.floor(cropWidth / 2)),
    screenWidth - cropWidth,
  )
  const cropY = Math.min(
    Math.max(0, targetY - Math.floor(cropHeight / 2)),
    screenHeight - cropHeight,
  )
  return {
    region: {
      x: cropX,
      y: cropY,
      width: cropWidth,
      height: cropHeight,
    },
    target: { x: targetX, y: targetY },
    relX: targetX - cropX,
    relY: targetY - cropY,
  }
}

export function crosshairFilter(cropWidth, cropHeight, relX, relY) {
  const arm = 16
  const thickness = 2
  const horizontalX = Math.max(0, relX - arm)
  const horizontalY = Math.max(0, relY - 1)
  const horizontalW = Math.max(1, Math.min(cropWidth - horizontalX, arm * 2 + 1))
  const horizontalH = Math.max(1, Math.min(thickness, cropHeight - horizontalY))
  const verticalX = Math.max(0, relX - 1)
  const verticalY = Math.max(0, relY - arm)
  const verticalW = Math.max(1, Math.min(thickness, cropWidth - verticalX))
  const verticalH = Math.max(1, Math.min(cropHeight - verticalY, arm * 2 + 1))

  return [
    `drawbox=x=${horizontalX}:y=${horizontalY}:w=${horizontalW}:h=${horizontalH}:color=red@1:t=fill`,
    `drawbox=x=${verticalX}:y=${verticalY}:w=${verticalW}:h=${verticalH}:color=red@1:t=fill`,
  ].join(',')
}
