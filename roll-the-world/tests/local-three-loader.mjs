const threeURL = new URL('../vendor/three.webgpu.js', import.meta.url).href

export function resolve(specifier, context, nextResolve) {
  if (specifier === 'three') return {url: threeURL, shortCircuit: true}
  return nextResolve(specifier, context)
}
