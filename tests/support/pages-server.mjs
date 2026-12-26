// Serves a build the way GitHub Pages does: under /<repo>/, with a 404 for unknown paths.
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, resolve, sep } from 'node:path'

const root = resolve(process.argv[2])
const base = '/ym-dallas-tournament-hub/'
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }
createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://local').pathname)
  const file = resolve(root, path.slice(base.length) || 'index.html')
  try {
    if (!path.startsWith(base) || !file.startsWith(root + sep)) throw new Error('outside site')
    const body = await readFile(file)
    res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }).end(body)
  } catch { res.writeHead(404).end('Not found') }
}).listen(Number(process.argv[3]))
