import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, isAbsolute, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const base = '/ps-web-games/'
const host = '127.0.0.1'
const port = 4173
const types = {
  '.css': 'text/css', '.html': 'text/html', '.js': 'text/javascript',
  '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
}

createServer(async (request, response) => {
  try {
    const url = new URL(request.url, `http://${host}:${port}`)
    if (!url.pathname.startsWith(base)) {
      response.writeHead(302, { Location: base }).end()
      return
    }
    const path = decodeURIComponent(url.pathname.slice(base.length))
    const file = resolve(root, path.endsWith('/') || path === '' ? `${path}index.html` : path)
    const target = relative(root, file)
    if (isAbsolute(target) || target.startsWith('..') || target.startsWith('.') || target.startsWith('node_modules')) {
      response.writeHead(404).end()
      return
    }
    const info = await stat(file)
    if (info.isDirectory()) {
      response.writeHead(308, { Location: `${url.pathname}/${url.search}` }).end()
      return
    }
    response.writeHead(200, {
      'Content-Type': types[extname(file)] ?? 'application/octet-stream',
      'Content-Length': info.size,
      'Cache-Control': 'no-cache',
    })
    if (request.method === 'HEAD') response.end()
    else createReadStream(file).pipe(response)
  } catch {
    response.writeHead(404).end()
  }
}).listen(port, host, () => console.log(`http://${host}:${port}${base}`))
