/** 仅用于设备定位。地图 SDK、地图选点和已有地标不经过这里。 */
export function deviceToMap(lat: number, lng: number, source: 'wgs84' | 'gcj02') {
  // 国内底图常用的粗略范围过滤，并非精确国界。
  if (source === 'gcj02' || lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271) {
    return { lat, lng }
  }

  // WGS-84 → GCJ-02 近似正算。先求南北、东西偏移（米），再按纬度换算为度。
  const x = lng - 105
  const y = lat - 35
  const sinPi = (v: number) => Math.sin(Math.PI * v)
  const common = (20 * sinPi(6 * x) + 20 * sinPi(2 * x)) * 2 / 3
  const north = -100 + 2*x + 3*y + 0.2*y*y + 0.1*x*y + 0.2*Math.sqrt(Math.abs(x))
    + common + (20*sinPi(y) + 40*sinPi(y/3) + 160*sinPi(y/12) + 320*sinPi(y/30)) * 2 / 3
  const east = 300 + x + 2*y + 0.1*x*x + 0.1*x*y + 0.1*Math.sqrt(Math.abs(x))
    + common + (20*sinPi(x) + 40*sinPi(x/3) + 150*sinPi(x/12) + 300*sinPi(x/30)) * 2 / 3

  const a = 6378245
  const e2 = 0.006693421622965943
  const rad = Math.PI / 180
  const m = 1 - e2 * Math.sin(lat * rad) ** 2
  const radius = a / Math.sqrt(m)
  return {
    lat: lat + north * m / (radius * (1 - e2) * rad),
    lng: lng + east / (radius * Math.cos(lat * rad) * rad),
  }
}
