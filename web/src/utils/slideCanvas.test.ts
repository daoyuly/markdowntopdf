import assert from 'node:assert/strict'
import { computeSlideScale, SLIDE_HEIGHT, SLIDE_WIDTH } from './slideCanvas'

assert.equal(SLIDE_WIDTH / SLIDE_HEIGHT, 16 / 9)
assert.equal(computeSlideScale(1440, 810), 1)
assert.equal(computeSlideScale(2880, 1620), 2)
assert.equal(computeSlideScale(800, 600), 800 / 1440)
assert.equal(computeSlideScale(1000, 450), 450 / 810)
assert.equal(computeSlideScale(0, 810), 0)
assert.equal(computeSlideScale(1440, 0), 0)
assert.equal(computeSlideScale(-1, 810), 0)
assert.equal(computeSlideScale(Number.NaN, 810), 0)

console.log('slide canvas tests passed')
