import { readFileSync } from 'node:fs'

import { setPointerAcceleration } from './src/acceleration.js'
import {
  buildPreviewGeometry,
  captureFrame,
  cropFilter,
  crosshairFilter,
  ppmToPng,
} from './src/capture.js'
import { assertWaylandSession, environmentInfo } from './src/environment.js'
import {
  clickAt,
  dragPointer,
  movePointerTo,
  pressKey,
  scrollPointer,
  typeText,
} from './src/input.js'

export const name = 'wayland-desktop-use'
export const inject = ['tools', 'attachments', 'computerUse']

// ---------------------------------------------------------------------------
// Skill data
// ---------------------------------------------------------------------------

function loadSkill() {
  const raw = readFileSync(new URL('./skill/SKILL.md', import.meta.url), 'utf8')
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(raw)
  const meta = {}
  if (match !== null) {
    for (const line of match[1].split(/\r?\n/)) {
      const index = line.indexOf(':')
      if (index > 0) meta[line.slice(0, index).trim()] = line.slice(index + 1).trim()
    }
  }
  return {
    name: meta.name ?? 'wayland-desktop-use',
    description: meta.description ?? 'Wayland desktop automation with drmtap-screenshot and ydotool.',
    whenToUse: meta.whenToUse ?? 'When a GUI desktop task needs screenshots or mouse and keyboard input on Linux Wayland.',
    content: match === null ? raw : raw.slice(match[0].length),
  }
}

// ---------------------------------------------------------------------------
// Image helpers
// ---------------------------------------------------------------------------

const IMAGE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['attachmentId', 'mediaType', 'bytes', 'width', 'height'],
  properties: {
    attachmentId: { type: 'string' },
    mediaType: { type: 'string', enum: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] },
    bytes: { type: 'integer' },
    width: { type: 'integer' },
    height: { type: 'integer' },
    name: { type: 'string' },
    originalDimensions: {
      type: 'object',
      additionalProperties: false,
      required: ['width', 'height'],
      properties: {
        width: { type: 'integer' },
        height: { type: 'integer' },
      },
    },
  },
}

const RECT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['x', 'y', 'width', 'height'],
  properties: {
    x: { type: 'integer' },
    y: { type: 'integer' },
    width: { type: 'integer' },
    height: { type: 'integer' },
  },
}

const ACCELERATION_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['state', 'device', 'canChange', 'error'],
  properties: {
    state: { type: 'string', enum: ['flat', 'adaptive', 'unknown', 'unsupported'] },
    device: { type: 'string' },
    canChange: { type: 'boolean' },
    error: { type: 'string' },
  },
}

function imageMeta(ref) {
  return {
    attachmentId: ref.attachmentId,
    mediaType: ref.mediaType,
    bytes: ref.bytes,
    width: ref.width,
    height: ref.height,
    ...(ref.name === undefined ? {} : { name: ref.name }),
    ...(ref.originalDimensions === undefined ? {} : { originalDimensions: { ...ref.originalDimensions } }),
  }
}

function imageBlock(image) {
  return {
    type: 'image',
    attachment: {
      attachmentId: image.attachmentId,
      mediaType: image.mediaType,
      bytes: image.bytes,
      width: image.width,
      height: image.height,
      ...(image.name === undefined ? {} : { name: image.name }),
      ...(image.originalDimensions === undefined ? {} : { originalDimensions: { ...image.originalDimensions } }),
    },
  }
}

function textBlock(text) {
  return { type: 'text', text }
}

function formatScreenshot(value) {
  const { image, region, screenWidth, screenHeight } = value
  const areaWidth = region === undefined ? screenWidth : region.width
  const areaHeight = region === undefined ? screenHeight : region.height
  const offsetX = region === undefined ? 0 : region.x
  const offsetY = region === undefined ? 0 : region.y
  const scaleX = areaWidth / image.width
  const scaleY = areaHeight / image.height

  const lines = [
    `Wayland screenshot. Screen: ${screenWidth}x${screenHeight} px.`,
    region === undefined
      ? 'Region: full screen.'
      : `Region: x=${region.x}, y=${region.y}, ${region.width}x${region.height} px.`,
    `Attached image: ${image.width}x${image.height} px.`,
  ]
  if (Math.abs(scaleX - 1) > 0.001 || Math.abs(scaleY - 1) > 0.001) {
    lines.push(
      `Image-to-screen mapping: screenX = ${offsetX} + imageX * ${scaleX.toFixed(4)}, screenY = ${offsetY} + imageY * ${scaleY.toFixed(4)}.`,
    )
  } else {
    lines.push(`Image-to-screen mapping: screenX = ${offsetX} + imageX, screenY = ${offsetY} + imageY.`)
  }
  lines.push('Pass screen pixel coordinates to wayland_click and wayland_move.')
  return lines.join('\n')
}

function formatPreview(value) {
  const { image, region, target, screenWidth, screenHeight } = value
  const scaleX = region.width / image.width
  const scaleY = region.height / image.height
  const lines = [
    `Wayland preview. Screen: ${screenWidth}x${screenHeight} px.`,
    `Crop region: x=${region.x}, y=${region.y}, ${region.width}x${region.height} px.`,
    `Target: screen pixel (${target.x}, ${target.y}), marked with a red crosshair. Attached image: ${image.width}x${image.height} px.`,
  ]
  if (Math.abs(scaleX - 1) > 0.001 || Math.abs(scaleY - 1) > 0.001) {
    lines.push(
      `Image-to-screen mapping: screenX = ${region.x} + imageX * ${scaleX.toFixed(4)}, screenY = ${region.y} + imageY * ${scaleY.toFixed(4)}.`,
    )
  } else {
    lines.push(`Image-to-screen mapping: screenX = ${region.x} + imageX, screenY = ${region.y} + imageY.`)
  }
  lines.push('The pointer was not moved and nothing was clicked. If the compositor draws the pointer into the scanout it may appear in the crop.')
  lines.push('Confirm the crosshair is on the target, then call wayland_click with the screen pixel coordinates.')
  return lines.join('\n')
}

function integerArg(value, field) {
  if (typeof value !== 'number' || !Number.isInteger(value)) throw new Error(`${field} must be an integer`)
  return value
}

function positiveIntegerArg(value, field) {
  const parsed = integerArg(value, field)
  if (parsed <= 0) throw new Error(`${field} must be positive`)
  return parsed
}

function attachmentService(ctx) {
  const attachments = ctx.get('attachments')
  if (attachments === undefined) {
    throw new Error('the attachment service is not available; cannot return the image')
  }
  return attachments
}

async function savePng(ctx, data, name) {
  const attachments = attachmentService(ctx)
  const ref = await attachments.saveImage({
    data,
    mediaType: 'image/png',
    name,
  })
  return imageMeta(ref)
}

// ---------------------------------------------------------------------------
// Plugin
// ---------------------------------------------------------------------------

export function apply(ctx) {
  ctx.computerUse.register('wayland-desktop-use')

  ctx.tools.register({
    name: 'wayland_environment',
    description: 'Check whether this Wayland desktop can be operated: Wayland session, drmtap-screenshot, ydotool and its daemon, ffmpeg, the libdrmtap helper, current user groups, screen size, and the KWin pointer-acceleration setting for the synthetic ydotool mouse. Call this first; an X11 session is unsupported.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {},
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        required: [
          'ok', 'sessionType', 'waylandDisplay', 'display', 'ffmpeg', 'ydotool',
          'screenshotCli', 'ydotoolSocket', 'groups', 'screenWidth',
          'screenHeight', 'provider', 'pointerAcceleration', 'error',
        ],
        properties: {
          ok: { type: 'boolean' },
          sessionType: { type: 'string' },
          waylandDisplay: { type: 'string' },
          display: { type: 'string' },
          ffmpeg: { type: 'string' },
          ydotool: { type: 'string' },
          screenshotCli: { type: 'string' },
          ydotoolSocket: { type: 'boolean' },
          groups: { type: 'string' },
          screenWidth: { type: 'integer' },
          screenHeight: { type: 'integer' },
          provider: { type: 'string' },
          pointerAcceleration: ACCELERATION_SCHEMA,
          error: { type: 'string' },
        },
      },
      render: (_args, value) => [textBlock(JSON.stringify(value, null, 2))],
    },
    isConcurrencySafe: () => true,
    async execute(_args, exec) {
      return await environmentInfo(ctx, exec.signal)
    },
  })

  ctx.tools.register({
    name: 'wayland_screenshot',
    description: 'Capture the Wayland desktop, or an optional screen-pixel region, through drmtap-screenshot and return the image. The result states the screen size, the image size, and the image-to-screen coordinate mapping.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        region: {
          ...RECT_SCHEMA,
          description: 'Optional region in screen pixels. Omit to capture the full screen.',
        },
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['screenWidth', 'screenHeight', 'image'],
        properties: {
          screenWidth: { type: 'integer' },
          screenHeight: { type: 'integer' },
          region: RECT_SCHEMA,
          image: IMAGE_SCHEMA,
        },
      },
      render: (_args, value) => [textBlock(formatScreenshot(value)), imageBlock(value.image)],
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      assertWaylandSession()
      const frame = await captureFrame(exec.signal)
      let area = null

      if (args.region !== undefined) {
        const { x, y, width, height } = args.region
        area = {
          x: integerArg(x, 'region.x'),
          y: integerArg(y, 'region.y'),
          width: integerArg(width, 'region.width'),
          height: integerArg(height, 'region.height'),
        }
        if (area.width <= 0 || area.height <= 0) {
          throw new Error('region.width and region.height must be positive')
        }
        if (area.x < 0 || area.y < 0 || area.x + area.width > frame.width || area.y + area.height > frame.height) {
          throw new Error(`region must stay inside the ${frame.width}x${frame.height} screen`)
        }
      }

      const filter = area === null ? undefined : cropFilter(area)
      const png = await ppmToPng(frame.ppm, filter, exec.signal)
      const image = await savePng(ctx, png, 'screenshot.png')

      return {
        screenWidth: frame.width,
        screenHeight: frame.height,
        ...(area === null ? {} : { region: area }),
        image,
      }
    },
  })

  ctx.tools.register({
    name: 'wayland_preview',
    description: 'Preview a guessed screen coordinate without moving the pointer or clicking: capture the Wayland desktop through drmtap-screenshot, crop the area around (x, y), and draw a red crosshair at that point. Use it to confirm a target coordinate before wayland_click.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['x', 'y'],
      properties: {
        x: { type: 'integer', description: 'Guessed screen pixel X.' },
        y: { type: 'integer', description: 'Guessed screen pixel Y.' },
        size: { type: 'integer', default: 240, description: 'Optional square crop size in screen pixels, 64 to 1024 (default 240).' },
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['screenWidth', 'screenHeight', 'region', 'target', 'image'],
        properties: {
          screenWidth: { type: 'integer' },
          screenHeight: { type: 'integer' },
          region: RECT_SCHEMA,
          target: {
            type: 'object',
            additionalProperties: false,
            required: ['x', 'y'],
            properties: { x: { type: 'integer' }, y: { type: 'integer' } },
          },
          image: IMAGE_SCHEMA,
        },
      },
      render: (_args, value) => [textBlock(formatPreview(value)), imageBlock(value.image)],
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      assertWaylandSession()
      const frame = await captureFrame(exec.signal)
      const targetX = integerArg(args.x, 'x')
      const targetY = integerArg(args.y, 'y')
      if (targetX < 0 || targetY < 0 || targetX >= frame.width || targetY >= frame.height) {
        throw new Error(`target (${targetX}, ${targetY}) is outside the ${frame.width}x${frame.height} screen`)
      }
      const size = args.size === undefined ? 240 : integerArg(args.size, 'size')
      if (size < 64 || size > 1024) throw new Error('size must be between 64 and 1024')

      const geometry = buildPreviewGeometry(frame.width, frame.height, targetX, targetY, size)
      const filter = [
        cropFilter(geometry.region),
        crosshairFilter(geometry.region.width, geometry.region.height, geometry.relX, geometry.relY),
      ].join(',')
      const png = await ppmToPng(frame.ppm, filter, exec.signal)
      const image = await savePng(ctx, png, 'preview.png')

      return {
        screenWidth: frame.width,
        screenHeight: frame.height,
        region: geometry.region,
        target: geometry.target,
        image,
      }
    },
  })

  ctx.tools.register({
    name: 'wayland_move',
    description: 'Move the Wayland pointer to a screen pixel coordinate. This uses relative motion after an edge reset and does not use ydotool absolute movement.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['x', 'y'],
      properties: {
        x: { type: 'integer', description: 'Screen pixel X.' },
        y: { type: 'integer', description: 'Screen pixel Y.' },
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['x', 'y'],
        properties: { x: { type: 'integer' }, y: { type: 'integer' } },
      },
      render: (_args, value) => [textBlock(`Moved the pointer to screen pixel (${value.x}, ${value.y}).`)],
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      assertWaylandSession()
      const x = integerArg(args.x, 'x')
      const y = integerArg(args.y, 'y')
      if (x < 0 || y < 0) throw new Error('x and y must be non-negative screen coordinates')
      await movePointerTo(x, y, exec.signal)
      return { x, y }
    },
  })

  ctx.tools.register({
    name: 'wayland_click',
    description: 'Move the Wayland pointer to a screen pixel coordinate and click. button 1 is left (default), 2 middle, 3 right; clicks defaults to 1.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['x', 'y'],
      properties: {
        x: { type: 'integer', description: 'Screen pixel X.' },
        y: { type: 'integer', description: 'Screen pixel Y.' },
        button: { type: 'integer', enum: [1, 2, 3], default: 1, description: '1 left, 2 middle, 3 right.' },
        clicks: { type: 'integer', default: 1, description: 'Number of clicks.' },
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['x', 'y', 'button', 'clicks'],
        properties: {
          x: { type: 'integer' },
          y: { type: 'integer' },
          button: { type: 'integer' },
          clicks: { type: 'integer' },
        },
      },
      render: (_args, value) => [textBlock(`Clicked screen pixel (${value.x}, ${value.y}) with button ${value.button}, ${value.clicks} time(s).`)],
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      assertWaylandSession()
      const x = integerArg(args.x, 'x')
      const y = integerArg(args.y, 'y')
      const button = args.button === undefined ? 1 : integerArg(args.button, 'button')
      const clicks = args.clicks === undefined ? 1 : integerArg(args.clicks, 'clicks')
      if (x < 0 || y < 0) throw new Error('x and y must be non-negative screen coordinates')
      if (button < 1 || button > 3) throw new Error('button must be 1, 2, or 3')
      if (clicks < 1 || clicks > 20) throw new Error('clicks must be between 1 and 20')
      await clickAt(x, y, button, clicks, exec.signal)
      return { x, y, button, clicks }
    },
  })

  ctx.tools.register({
    name: 'wayland_drag',
    description: 'Drag the Wayland pointer from one screen coordinate to another: move to the start, press the requested button, move in small steps, then release. The button is released even if the drag fails or is cancelled.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['fromX', 'fromY', 'toX', 'toY'],
      properties: {
        fromX: { type: 'integer', description: 'Start screen pixel X.' },
        fromY: { type: 'integer', description: 'Start screen pixel Y.' },
        toX: { type: 'integer', description: 'End screen pixel X.' },
        toY: { type: 'integer', description: 'End screen pixel Y.' },
        button: { type: 'integer', enum: [1, 2, 3], default: 1, description: '1 left, 2 middle, 3 right.' },
        steps: { type: 'integer', default: 10, description: 'Number of intermediate moves, 2 to 50 (default 10).' },
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['fromX', 'fromY', 'toX', 'toY', 'button', 'steps'],
        properties: {
          fromX: { type: 'integer' },
          fromY: { type: 'integer' },
          toX: { type: 'integer' },
          toY: { type: 'integer' },
          button: { type: 'integer' },
          steps: { type: 'integer' },
        },
      },
      render: (_args, value) => [textBlock(`Dragged from (${value.fromX}, ${value.fromY}) to (${value.toX}, ${value.toY}) with button ${value.button}.`)],
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      assertWaylandSession()
      const fromX = integerArg(args.fromX, 'fromX')
      const fromY = integerArg(args.fromY, 'fromY')
      const toX = integerArg(args.toX, 'toX')
      const toY = integerArg(args.toY, 'toY')
      const button = args.button === undefined ? 1 : integerArg(args.button, 'button')
      const steps = args.steps === undefined ? 10 : integerArg(args.steps, 'steps')
      if (fromX < 0 || fromY < 0 || toX < 0 || toY < 0) {
        throw new Error('coordinates must be non-negative screen pixels')
      }
      if (button < 1 || button > 3) throw new Error('button must be 1, 2, or 3')
      if (steps < 2 || steps > 50) throw new Error('steps must be between 2 and 50')
      await dragPointer(fromX, fromY, toX, toY, button, steps, exec.signal)
      return { fromX, fromY, toX, toY, button, steps }
    },
  })

  ctx.tools.register({
    name: 'wayland_type',
    description: 'Type text into the focused Wayland window through ydotool. Plain ASCII is the most reliable; non-ASCII text may depend on the keyboard map.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['text'],
      properties: {
        text: { type: 'string', description: 'Text to type.' },
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['textLength'],
        properties: { textLength: { type: 'integer' } },
      },
      render: (_args, value) => [textBlock(`Typed ${value.textLength} character(s).`)],
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      assertWaylandSession()
      if (typeof args.text !== 'string') throw new Error('text must be a string')
      await typeText(args.text, exec.signal)
      return { textLength: args.text.length }
    },
  })

  ctx.tools.register({
    name: 'wayland_key',
    description: 'Send one key or key combination to the focused Wayland window through ydotool, using xdotool-style names such as ctrl+l, Return, Escape, Tab, ctrl+shift+s, or Page_Up.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['key'],
      properties: {
        key: { type: 'string', description: 'Key combination such as ctrl+l or Return. Modifiers use + and the final token is the key.' },
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['key'],
        properties: { key: { type: 'string' } },
      },
      render: (_args, value) => [textBlock(`Pressed ${value.key}.`)],
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      assertWaylandSession()
      if (typeof args.key !== 'string' || args.key.trim() === '') throw new Error('key must be a non-empty string')
      await pressKey(args.key, exec.signal)
      return { key: args.key }
    },
  })

  ctx.tools.register({
    name: 'wayland_scroll',
    description: 'Scroll the Wayland desktop at the current pointer position. direction is up or down; amount is the number of wheel steps.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['direction'],
      properties: {
        direction: { type: 'string', enum: ['up', 'down'], description: 'Wheel direction.' },
        amount: { type: 'integer', default: 1, description: 'Number of wheel steps.' },
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['direction', 'amount'],
        properties: {
          direction: { type: 'string', enum: ['up', 'down'] },
          amount: { type: 'integer' },
        },
      },
      render: (_args, value) => [textBlock(`Scrolled ${value.direction} by ${value.amount} step(s).`)],
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      assertWaylandSession()
      const direction = args.direction
      if (direction !== 'up' && direction !== 'down') throw new Error('direction must be "up" or "down"')
      const amount = args.amount === undefined ? 1 : integerArg(args.amount, 'amount')
      if (amount < 1 || amount > 50) throw new Error('amount must be between 1 and 50')
      await scrollPointer(direction, amount, exec.signal)
      return { direction, amount }
    },
  })

  ctx.tools.register({
    name: 'wayland_pointer_acceleration',
    description: 'Change the KWin pointer acceleration profile of the synthetic ydotoold mouse between "flat" and "adaptive". Only the ydotoold virtual device is changed, not physical mice; the setting persists in KDE settings. Do not call this without explicit user consent. "flat" disables acceleration for precise relative positioning; "adaptive" restores the default.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['profile'],
      properties: {
        profile: { type: 'string', enum: ['flat', 'adaptive'], description: 'Target pointer acceleration profile for the ydotoold virtual device.' },
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['device', 'before', 'after', 'changed'],
        properties: {
          device: { type: 'string' },
          before: { type: 'string', enum: ['flat', 'adaptive', 'unknown', 'unsupported'] },
          after: { type: 'string', enum: ['flat', 'adaptive', 'unknown', 'unsupported'] },
          changed: { type: 'boolean' },
        },
      },
      render: (_args, value) => [
        textBlock(value.changed
          ? `Changed ${value.device} pointer acceleration from ${value.before} to ${value.after}.`
          : `${value.device} pointer acceleration is already ${value.after}.`),
      ],
    },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      assertWaylandSession()
      const profile = args.profile
      if (profile !== 'flat' && profile !== 'adaptive') throw new Error('profile must be "flat" or "adaptive"')
      return await setPointerAcceleration(profile, exec.signal)
    },
  })

  const skill = loadSkill()
  ctx.inject(['skills'], (skillCtx) => {
    skillCtx.skills.register({
      name: skill.name,
      description: skill.description,
      whenToUse: skill.whenToUse,
      content: skill.content,
      source: 'runtime',
      invocation: { modelInvocable: true, userInvocable: true },
    })
  })
}
