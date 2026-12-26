// Runs every browser test file at the same time, each with its own server and database.
import { execFileSync, spawn } from 'node:child_process'
import { readdirSync } from 'node:fs'

const wanted = process.argv.slice(2)
const files = readdirSync('tests/e2e').filter((f) => f.endsWith('.spec.ts') && (!wanted.length || wanted.some((w) => f.includes(w))))
// Vite allows one build per project at a time, so build first (under a second each), then test in parallel.
files.forEach((_, slot) => execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--logLevel', 'error', '--outDir', `node_modules/.e2e-dist-${slot}`], {
  stdio: 'inherit',
  env: { ...process.env, VITE_SUPABASE_URL: `http://localhost:${54330 + slot}`, VITE_SUPABASE_PUBLISHABLE_KEY: 'local' },
}))
const results = await Promise.all(files.map((file, slot) => new Promise((resolve) => {
  const child = spawn(process.execPath, ['node_modules/@playwright/test/cli.js', 'test', `tests/e2e/${file}`, '--reporter=line'], { env: { ...process.env, E2E_SLOT: String(slot), E2E_BUILT: '1' } })
  let out = ''
  child.stdout.on('data', (d) => { out += d })
  child.stderr.on('data', (d) => { out += d })
  child.on('close', (code) => {
    console.log(`\n=== ${file}: ${code === 0 ? 'passed' : 'FAILED'}\n${out.split('\n').filter((l) => l.trim() && (code !== 0 || !l.startsWith('[WebServer]'))).join('\n')}`)
    resolve(code)
  })
})))
process.exit(results.every((c) => c === 0) ? 0 : 1)
