import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  buildPreviewGeometry,
  cropFilter,
  crosshairFilter,
} from '../src/capture.js'

describe('preview geometry', () => {
  it('clamps a crop at the top-left edge', () => {
    const geometry = buildPreviewGeometry(100, 100, 0, 0, 240)
    assert.deepEqual(geometry.region, { x: 0, y: 0, width: 100, height: 100 })
    assert.deepEqual(geometry.target, { x: 0, y: 0 })
    assert.deepEqual([geometry.relX, geometry.relY], [0, 0])
  })

  it('centers a crop on an interior target', () => {
    const geometry = buildPreviewGeometry(100, 100, 50, 40, 40)
    assert.deepEqual(geometry.region, { x: 30, y: 20, width: 40, height: 40 })
    assert.deepEqual([geometry.relX, geometry.relY], [20, 20])
  })

  it('clamps a crop at the bottom-right edge', () => {
    const geometry = buildPreviewGeometry(100, 100, 99, 99, 40)
    assert.deepEqual(geometry.region, { x: 60, y: 60, width: 40, height: 40 })
    assert.deepEqual([geometry.relX, geometry.relY], [39, 39])
  })

  it('builds valid crop and crosshair filters', () => {
    const geometry = buildPreviewGeometry(100, 100, 50, 50, 40)
    const crop = cropFilter(geometry.region)
    assert.equal(crop, 'crop=40:40:30:30')
    const crosshair = crosshairFilter(40, 40, geometry.relX, geometry.relY)
    assert.match(crosshair, /^drawbox=x=\d+:y=\d+:w=\d+:h=\d+:color=red@1:t=fill,/)
    assert.equal((crosshair.match(/drawbox=/g) ?? []).length, 2)
  })
})
