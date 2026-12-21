// node --experimental-test-module-mocks --test app/tests/geo.test.mjs
import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { deviceToMap } from '../src/native/mapCoordinates.ts'

// 南门附近模拟 GPS 输入和预期地图位置，非实地测量。
const position = { coords: { latitude: 39.947926, longitude: 116.335327, accuracy: 8 } }
const gate = { lat: 39.949253, lng: 116.341471 }
let native = false
mock.module('@capacitor/core', {
  namedExports: { Capacitor: { isNativePlatform: () => native } },
})
mock.module('@capacitor/geolocation', {
  namedExports: { Geolocation: {
    getCurrentPosition: async () => position,
    watchPosition: async (_, callback) => { callback(position); return '1' },
    clearWatch: async () => {},
  } },
})
const { getCurrentFix, watchFix, distanceMeters } = await import('../src/native/geo.ts')

for (const platform of ['web', 'native']) {
  test(platform + ' single and watched fixes use map coordinates once', async () => {
    native = platform === 'native'
    if (!native) {
      Object.defineProperty(navigator, 'geolocation', { configurable: true, value: {
        getCurrentPosition: callback => callback(position),
        watchPosition: callback => { callback(position); return 1 },
        clearWatch: () => {},
      } })
    }
    const first = await getCurrentFix()
    let tracked
    const stop = await watchFix(fix => { tracked = fix })
    stop()
    for (const fix of [first, tracked]) {
      assert.ok(distanceMeters(fix.lat, fix.lng, gate.lat, gate.lng) < 1)
      assert.equal(fix.accuracy, 8)
    }
  })
}

test('GCJ-02 and points outside conversion bounds stay unchanged', () => {
  assert.deepEqual(deviceToMap(gate.lat, gate.lng, 'gcj02'), gate)
  assert.deepEqual(deviceToMap(51.5, -0.1, 'wgs84'), { lat: 51.5, lng: -0.1 })
})
