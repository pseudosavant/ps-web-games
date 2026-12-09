import * as THREE from 'three'

export const PALETTE = {
  cream: '#fff0cf',
  coral: '#f36f64',
  pink: '#ed92ba',
  yellow: '#ffc74d',
  turquoise: '#37b8ad',
  mint: '#8bd2af',
  blue: '#639bc9',
  glass: '#284b65',
  leaf: '#60b781',
  leafLight: '#a1d26e',
  wood: '#c48354',
  coffee: '#563b39',
  dark: '#35434a',
  white: '#fff9e9'
}

const geometry = {
  box: new THREE.BoxGeometry(1, 1, 1),
  cylinder: new THREE.CylinderGeometry(0.5, 0.5, 1, 10),
  tapered: new THREE.CylinderGeometry(0.5, 0.39, 1, 10),
  cone: new THREE.ConeGeometry(0.5, 1, 10),
  sphere: new THREE.IcosahedronGeometry(0.5, 1),
  ring: new THREE.TorusGeometry(0.5, 0.08, 5, 12)
}

const materials = Object.fromEntries(Object.entries(PALETTE).map(([name, color]) => [
  name,
  new THREE.MeshStandardMaterial({ color, roughness: 0.86, metalness: 0, flatShading: true })
]))

function part(group, shape, color, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) {
  const mesh = new THREE.Mesh(geometry[shape], materials[color])
  mesh.position.set(x, y, z)
  mesh.scale.set(sx, sy, sz)
  mesh.rotation.set(rx, ry, rz)
  mesh.castShadow = true
  mesh.receiveShadow = true
  group.add(mesh)
  return mesh
}

function box(group, color, x, y, z, sx, sy, sz) {
  return part(group, 'box', color, x, y, z, sx, sy, sz)
}

function cylinder(group, color, x, y, z, diameter, height, depth = diameter) {
  return part(group, 'cylinder', color, x, y, z, diameter, height, depth)
}

function tube(group, color, start, end, diameter) {
  const a = new THREE.Vector3(...start)
  const b = new THREE.Vector3(...end)
  const direction = b.clone().sub(a)
  const mesh = cylinder(group, color, ...a.clone().add(b).multiplyScalar(0.5).toArray(), diameter, direction.length())
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize())
  return mesh
}

function wheels(group, length, width, radius, y = radius) {
  for (const x of [-length * 0.32, length * 0.32]) {
    for (const z of [-(width / 2 - 0.1), width / 2 - 0.1]) {
      part(group, 'cylinder', 'dark', x, y, z, radius * 2, 0.2, radius * 2, Math.PI / 2)
    }
  }
}

function passengerCar(group, color, length, width, height, taxi = false) {
  box(group, color, 0, 0.65, 0, length, 0.7, width)
  box(group, 'glass', -0.12, 1.13, 0, length * 0.52, 0.65, width * 0.88)
  box(group, color, -0.12, height - 0.09, 0, length * 0.45, 0.18, width * 0.93)
  wheels(group, length, width, 0.36)
  box(group, 'cream', length / 2 + 0.015, 0.7, 0, 0.04, 0.17, width * 0.72)
  box(group, 'coral', -length / 2 - 0.015, 0.7, 0, 0.04, 0.15, width * 0.72)
  if (taxi) box(group, 'cream', -0.12, height + 0.075, 0, 0.48, 0.15, 0.27)
}

/**
 * Shared, bottom-centered models in meters. The footprint is [x, z].
 * Size is an effective pickup length. Volume is an arcade growth credit in m³.
 * Templates share geometry and materials so callers can batch their meshes.
 */
export function createPropTemplates() {
  const templates = new Map()
  const add = (name, label, size, volume, footprint, height, build) => {
    const group = new THREE.Group()
    group.name = name
    build(group)
    const bounds = new THREE.Box3().setFromObject(group)
    const center = bounds.getCenter(new THREE.Vector3())
    for (const mesh of group.children) {
      mesh.position.x -= center.x
      mesh.position.y -= bounds.min.y
      mesh.position.z -= center.z
    }
    group.updateMatrixWorld(true)
    templates.set(name, { group, label, size, volume, footprint, height })
  }

  add('sugar', 'Sugar packet', 0.035, 0.000018, [0.04, 0.025], 0.006, g => {
    box(g, 'cream', 0, 0.003, 0, 0.04, 0.006, 0.025)
    box(g, 'coral', 0, 0.0062, 0, 0.011, 0.001, 0.022)
  })

  add('cookie', 'Cookie', 0.065, 0.0001, [0.075, 0.075], 0.017, g => {
    cylinder(g, 'wood', 0, 0.007, 0, 0.075, 0.014)
    for (const [x, z] of [[-0.016, 0.009], [0.013, 0.015], [0.003, -0.016]]) {
      box(g, 'coffee', x, 0.015, z, 0.008, 0.004, 0.008)
    }
  })

  add('cup', 'Coffee cup', 0.1, 0.0004, [0.13, 0.09], 0.12, g => {
    part(g, 'tapered', 'coral', -0.01, 0.06, 0, 0.09, 0.12, 0.09)
    cylinder(g, 'cream', -0.01, 0.119, 0, 0.091, 0.008)
    cylinder(g, 'coffee', -0.01, 0.1235, 0, 0.073, 0.002)
    part(g, 'ring', 'coral', 0.038, 0.065, 0, 0.052, 0.06, 0.052)
  })

  add('plate', 'Café plate', 0.16, 0.0012, [0.22, 0.22], 0.025, g => {
    cylinder(g, 'cream', 0, 0.01, 0, 0.22, 0.02)
    cylinder(g, 'turquoise', 0, 0.021, 0, 0.16, 0.005)
  })

  add('book', 'Paperback', 0.19, 0.002, [0.17, 0.24], 0.04, g => {
    box(g, 'coral', 0, 0.003, 0, 0.17, 0.006, 0.24)
    box(g, 'cream', 0.002, 0.02, 0, 0.16, 0.03, 0.23)
    box(g, 'coral', 0, 0.037, 0, 0.17, 0.006, 0.24)
    box(g, 'yellow', -0.083, 0.02, 0, 0.008, 0.04, 0.24)
  })

  add('bottle', 'Water bottle', 0.18, 0.0018, [0.08, 0.08], 0.25, g => {
    cylinder(g, 'blue', 0, 0.09, 0, 0.08, 0.18)
    cylinder(g, 'mint', 0, 0.105, 0, 0.082, 0.065)
    cylinder(g, 'blue', 0, 0.205, 0, 0.035, 0.05)
    cylinder(g, 'yellow', 0, 0.24, 0, 0.04, 0.02)
  })

  add('plant', 'Potted plant', 0.38, 0.025, [0.42, 0.35], 0.58, g => {
    part(g, 'tapered', 'coral', 0, 0.13, 0, 0.27, 0.26, 0.27)
    cylinder(g, 'coffee', 0, 0.26, 0, 0.23, 0.008)
    part(g, 'sphere', 'leaf', -0.065, 0.38, 0, 0.19, 0.32, 0.22, 0, 0, 0.3)
    part(g, 'sphere', 'leafLight', 0.065, 0.4, -0.035, 0.19, 0.3, 0.22, 0, 0, -0.35)
    part(g, 'sphere', 'leaf', 0, 0.4, 0.06, 0.18, 0.3, 0.2)
  })

  add('chair', 'Park chair', 0.6, 0.1, [0.48, 0.5], 0.85, g => {
    for (const x of [-0.18, 0.18]) {
      for (const z of [-0.18, 0.18]) box(g, 'turquoise', x, 0.22, z, 0.035, 0.44, 0.035)
    }
    box(g, 'turquoise', 0, 0.45, 0, 0.48, 0.045, 0.46)
    box(g, 'turquoise', 0, 0.67, -0.21, 0.46, 0.36, 0.045)
  })

  add('cafeTable', 'Café table', 0.7, 0.18, [0.8, 0.8], 0.75, g => {
    cylinder(g, 'yellow', 0, 0.72, 0, 0.8, 0.06)
    cylinder(g, 'cream', 0, 0.36, 0, 0.075, 0.72)
    cylinder(g, 'cream', 0, 0.025, 0, 0.48, 0.05)
  })

  add('bin', 'Street bin', 0.72, 0.22, [0.55, 0.55], 1, g => {
    cylinder(g, 'turquoise', 0, 0.43, 0, 0.5, 0.86)
    cylinder(g, 'cream', 0, 0.9, 0, 0.55, 0.2)
    box(g, 'dark', 0, 0.9, 0.265, 0.28, 0.1, 0.018)
    cylinder(g, 'dark', 0, 0.045, 0, 0.52, 0.09)
  })

  add('bike', 'City bike', 1.1, 0.5, [1.7, 0.48], 1.02, g => {
    for (const x of [-0.53, 0.53]) part(g, 'ring', 'dark', x, 0.32, 0, 0.55, 0.55, 0.55)
    const rear = [-0.53, 0.32, 0]
    const pedal = [0, 0.32, 0]
    const saddle = [-0.15, 0.78, 0]
    const head = [0.32, 0.85, 0]
    const front = [0.53, 0.32, 0]
    for (const [a, b] of [[rear, pedal], [rear, saddle], [saddle, pedal], [saddle, head], [pedal, head], [head, front]]) {
      tube(g, 'coral', a, b, 0.045)
    }
    box(g, 'dark', -0.15, 0.81, 0, 0.27, 0.055, 0.18)
    tube(g, 'cream', head, [0.29, 0.98, 0], 0.04)
    tube(g, 'cream', [0.29, 0.98, -0.22], [0.29, 0.98, 0.22], 0.04)
  })

  add('bench', 'Park bench', 1.2, 0.75, [1.7, 0.6], 0.9, g => {
    for (const z of [-0.15, 0.09]) box(g, 'wood', 0, 0.46, z, 1.7, 0.065, 0.2)
    for (const y of [0.66, 0.84]) box(g, 'wood', 0, y, -0.25, 1.7, 0.14, 0.055)
    for (const x of [-0.6, 0.6]) {
      box(g, 'turquoise', x, 0.22, 0, 0.09, 0.44, 0.5)
      box(g, 'turquoise', x, 0.65, -0.25, 0.06, 0.48, 0.06)
    }
  })

  add('umbrella', 'Patio umbrella', 1.45, 1.1, [2.3, 2.3], 2.7, g => {
    cylinder(g, 'cream', 0, 0.045, 0, 0.55, 0.09)
    cylinder(g, 'wood', 0, 1.28, 0, 0.055, 2.56)
    part(g, 'cone', 'coral', 0, 2.46, 0, 2.3, 0.48, 2.3)
  })

  add('cart', 'Snack cart', 1.6, 2, [1.7, 1], 2.05, g => {
    box(g, 'turquoise', 0, 0.73, 0, 1.55, 0.92, 0.86)
    box(g, 'cream', 0, 1.21, 0, 1.7, 0.07, 0.95)
    for (const x of [-0.68, 0.68]) box(g, 'cream', x, 1.58, 0, 0.045, 0.75, 0.045)
    box(g, 'yellow', 0, 1.98, 0, 1.7, 0.14, 0.95)
    for (const z of [-0.43, 0.43]) part(g, 'cylinder', 'dark', -0.48, 0.25, z, 0.5, 0.12, 0.5, Math.PI / 2)
    box(g, 'coral', 0, 0.84, 0.438, 0.96, 0.37, 0.025)
  })

  add('taxi', 'NYC taxi', 3.3, 16, [4.6, 1.85], 1.75, g => {
    passengerCar(g, 'yellow', 4.5, 1.85, 1.6, true)
  })

  add('car', 'City car', 3.2, 14, [4.4, 1.8], 1.5, g => {
    passengerCar(g, 'coral', 4.3, 1.8, 1.5)
  })

  add('van', 'Delivery van', 4, 30, [5.4, 2.15], 2.6, g => {
    box(g, 'cream', -0.25, 1.55, 0, 4.9, 2.1, 2.1)
    box(g, 'glass', 1.9, 1.75, 0, 1.3, 0.9, 2.12)
    box(g, 'cream', 1.9, 2.28, 0, 1.3, 0.16, 2.15)
    box(g, 'turquoise', -0.35, 1.35, 0, 4.6, 0.35, 2.12)
    wheels(g, 5.4, 2.1, 0.44)
    box(g, 'yellow', 2.465, 0.83, 0, 0.045, 0.22, 1.6)
    box(g, 'coral', -2.715, 0.83, 0, 0.045, 0.3, 1.5)
  })

  add('bus', 'City bus', 6.4, 115, [11.1, 2.7], 3.2, g => {
    box(g, 'turquoise', 0, 1.65, 0, 11, 2.7, 2.6)
    box(g, 'glass', 0.04, 2.3, 0, 10.88, 1.05, 2.62)
    box(g, 'cream', 0, 3.06, 0, 11.05, 0.28, 2.65)
    box(g, 'yellow', 0, 1.35, 0, 11.02, 0.2, 2.63)
    wheels(g, 11, 2.6, 0.53)
    box(g, 'cream', 5.52, 0.95, 0, 0.04, 0.24, 1.9)
    box(g, 'coral', -5.52, 0.95, 0, 0.04, 0.3, 1.9)
    box(g, 'dark', 3.7, 1.55, 1.325, 0.95, 2.1, 0.025)
  })

  add('tree', 'Park tree', 5.5, 85, [5, 4.6], 9, g => {
    cylinder(g, 'wood', 0, 2.2, 0, 0.65, 4.4)
    part(g, 'sphere', 'leaf', -0.8, 5.3, 0, 3.4, 4.8, 4)
    part(g, 'sphere', 'leafLight', 0.8, 5.8, -0.45, 3.4, 4.6, 3.6)
    part(g, 'sphere', 'leaf', 0.15, 6.8, 0.4, 3.2, 4.4, 3.5)
  })

  add('kiosk', 'Park kiosk', 5, 85, [5, 3.9], 4, g => {
    box(g, 'cream', 0, 1.58, 0, 4.6, 3.16, 3)
    box(g, 'glass', 0, 1.94, 1.51, 3.8, 1.45, 0.04)
    box(g, 'turquoise', 0, 0.65, 1.54, 4.6, 1.3, 0.06)
    box(g, 'wood', 0, 1.35, 1.62, 4.85, 0.13, 0.35)
    box(g, 'coral', 0, 3.28, 0, 5, 0.24, 3.4)
    box(g, 'yellow', 0, 2.8, 1.72, 4.85, 0.2, 0.8)
    box(g, 'turquoise', 0, 3.7, 0, 2.8, 0.6, 0.15)
  })

  add('sculpture', 'Park sculpture', 8, 220, [10, 8], 12, g => {
    box(g, 'cream', 0, 0.55, 0, 5.5, 1.1, 5.5)
    part(g, 'ring', 'coral', 0, 5.1, 0, 7.6, 7.6, 7.6, 0.15, 0.5, 0.15)
    part(g, 'ring', 'turquoise', 0, 7, 0, 6, 6, 6, 0.1, -0.6, -0.45)
    part(g, 'sphere', 'yellow', 1.3, 10.55, 0, 2.9, 2.9, 2.9)
  })

  return templates
}
