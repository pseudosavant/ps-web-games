export function createMinimap(world, canvas) {
  const ctx = canvas.getContext('2d')
  const background = document.createElement('canvas')
  background.width = canvas.width
  background.height = canvas.height
  const base = background.getContext('2d')
  const buildings = world.objects.filter(object => object.type === 'building')
  const b = world.bounds, width = canvas.width, height = canvas.height
  const scale = Math.min((width - 20) / (b.maxX - b.minX), (height - 20) / (b.maxZ - b.minZ))
  const ox = (width - (b.maxX - b.minX) * scale) / 2, oz = (height - (b.maxZ - b.minZ) * scale) / 2
  const point = (x, z) => [ox + (x - b.minX) * scale, oz + (z - b.minZ) * scale]
  let dirty = true, builds = 0, zoom = 1
  function polygon(points, color) {
    if (!points?.length) return
    base.beginPath()
    points.forEach((p, i) => { const [x, z] = point(...p); if (!i) base.moveTo(x, z); else base.lineTo(x, z) })
    base.closePath()
    base.fillStyle = color
    base.fill()
  }
  function rebuild() {
    base.fillStyle = '#eee9d9'
    base.fillRect(0, 0, width, height)
    for (const park of world.parks) polygon(park.polygon, '#aed0a2')
    base.strokeStyle = '#c2bdae'
    for (const road of world.roads) {
      if (['footway', 'path', 'steps'].includes(road.kind)) continue
      base.lineWidth = Math.max(1, (road.width || 12) * scale)
      base.beginPath()
      road.points.forEach((p, i) => { const [x, z] = point(...p); if (!i) base.moveTo(x, z); else base.lineTo(x, z) })
      base.stroke()
    }
    for (const object of buildings) if (!object.collected) polygon(object.footprint, '#9aa5a4')
    base.fillStyle = '#50645e'
    base.font = 'bold 9px system-ui'
    base.fillText('N ↑', width - 28, 15)
    dirty = false
    builds++
  }
  return {
    invalidate() { dirty = true },
    get builds() { return builds },
    get zoom() { return zoom },
    setZoom(level) { zoom = Math.max(1, Math.min(8, Number(level) || 1)); return zoom },
    zoomBy(delta) { zoom = Math.max(1, Math.min(8, zoom * Math.pow(1.5, Number(delta) || 0))); return zoom },
    draw(player, collections = [], options = {}) {
      if (dirty) rebuild()
      const [playerX, playerZ] = point(player.x, player.z)
      const project = (x, z) => {
        const p = point(x, z)
        return zoom === 1 ? p : [width / 2 + (p[0] - playerX) * zoom, height / 2 + (p[1] - playerZ) * zoom]
      }
      const inView = (x, z) => x >= 0 && x <= width && z >= 0 && z <= height
      if (zoom === 1) ctx.drawImage(background, 0, 0)
      else {
        ctx.fillStyle = '#eee9d9'
        ctx.fillRect(0, 0, width, height)
        ctx.drawImage(background, width / 2 - playerX * zoom, height / 2 - playerZ * zoom, width * zoom, height * zoom)
      }
      for (const target of options.targets || []) {
        const [x, z] = project(target.x, target.z)
        if (!inView(x, z)) continue
        ctx.beginPath()
        ctx.arc(x, z, 2.5, 0, Math.PI * 2)
        ctx.fillStyle = '#d19b3e'
        ctx.fill()
      }
      for (let i = 0; i < collections.length; i++) {
        const collection = collections[i], [x, z] = project(collection.anchor.x, collection.anchor.z)
        if (!inView(x, z)) continue
        ctx.beginPath()
        ctx.arc(x, z, 5, 0, Math.PI * 2)
        ctx.fillStyle = collection.complete ? '#50784d' : '#fff9e8'
        ctx.fill()
        ctx.strokeStyle = '#50784d'
        ctx.lineWidth = 1
        ctx.stroke()
        ctx.fillStyle = collection.complete ? '#fff9e8' : '#243d37'
        ctx.font = 'bold 7px system-ui'
        ctx.textAlign = 'center'
        ctx.fillText(String(i + 1), x, z + 2.5)
      }
      const [px, pz] = project(player.x, player.z)
      if (options.waypoint) {
        const [targetX, targetZ] = project(options.waypoint.x, options.waypoint.z)
        const dx = targetX - px, dz = targetZ - pz
        const fraction = Math.max(0, Math.min(1, dx > 0 ? (width - 12 - px) / dx : dx < 0 ? (12 - px) / dx : 1,
          dz > 0 ? (height - 12 - pz) / dz : dz < 0 ? (12 - pz) / dz : 1))
        const wx = Math.max(12, Math.min(width - 12, px + dx * fraction)), wz = Math.max(12, Math.min(height - 12, pz + dz * fraction))
        ctx.beginPath()
        ctx.moveTo(px, pz)
        ctx.lineTo(wx, wz)
        ctx.strokeStyle = '#dd795e'
        ctx.lineWidth = 2
        ctx.setLineDash?.([4, 4])
        ctx.stroke()
        ctx.setLineDash?.([])
        ctx.beginPath()
        ctx.arc(wx, wz, 6, 0, Math.PI * 2)
        ctx.fillStyle = '#dd795e'
        ctx.fill()
        ctx.strokeStyle = '#fff9e8'
        ctx.stroke()
      }
      ctx.beginPath()
      ctx.arc(px, pz, Math.max(4, player.radius * scale * zoom), 0, Math.PI * 2)
      ctx.fillStyle = '#ef7562'
      ctx.fill()
      ctx.strokeStyle = '#fff9e8'
      ctx.lineWidth = 2
      ctx.stroke()
      if (Number.isFinite(options.yaw)) {
        const angle = options.yaw, forwardX = -Math.sin(angle), forwardZ = -Math.cos(angle)
        const rightX = Math.cos(angle), rightZ = -Math.sin(angle)
        ctx.beginPath()
        ctx.moveTo(px + forwardX * 11, pz + forwardZ * 11)
        ctx.lineTo(px - forwardX * 5 + rightX * 5, pz - forwardZ * 5 + rightZ * 5)
        ctx.lineTo(px - forwardX * 5 - rightX * 5, pz - forwardZ * 5 - rightZ * 5)
        ctx.closePath()
        ctx.fillStyle = '#243d37'
        ctx.fill()
        ctx.strokeStyle = '#fff9e8'
        ctx.lineWidth = 1.5
        ctx.stroke()
      }
      if (zoom > 1) {
        ctx.fillStyle = '#243d37'
        ctx.font = 'bold 9px system-ui'
        ctx.textAlign = 'right'
        ctx.fillText('N ↑', width - 10, 15)
      }
    }
  }
}
