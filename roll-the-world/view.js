// Fog measures distance from the camera, which can be kilometers above a large roll.
export function getViewRange(cameraDistance, districtSpan, {farDistance} = {}) {
  const distance = Math.max(0, Number.isFinite(cameraDistance) ? cameraDistance : 0)
  const span = Math.max(1, Number.isFinite(districtSpan) ? districtSpan : 1600)
  const t = Math.max(0, Math.min(1, (distance - 60) / 740))
  const blend = t * t * (3 - 2 * t)
  let fogNear = 620 + (distance + span * 1.05 - 620) * blend
  let fogFar = fogNear + 930 + (Math.max(930, span * 1.8) - 930) * blend
  const far = Number.isFinite(farDistance) && farDistance > 0 ? Math.max(50, farDistance) : Math.max(3500, fogFar + span * .3, distance + span * 2 + 600)
  fogFar = Math.min(fogFar, far * .995)
  fogNear = Math.min(fogNear, fogFar * .95)
  return {fogNear, fogFar, far}
}

// Cover the district and the surrounding ground without an arbitrary multi-kilometer minimum.
export function getSceneFarDistance(position, bounds, height = 500, padding = 300) {
  const x = Number.isFinite(position?.x) ? position.x : 0
  const y = Number.isFinite(position?.y) ? position.y : 0
  const z = Number.isFinite(position?.z) ? position.z : 0
  const dx = Math.max(Math.abs(x - bounds.minX + padding), Math.abs(x - bounds.maxX - padding))
  const dz = Math.max(Math.abs(z - bounds.minZ + padding), Math.abs(z - bounds.maxZ - padding))
  const dy = Math.max(Math.abs(y + 1), Math.abs(y - height))
  return Math.hypot(dx, dy, dz) + 80
}
