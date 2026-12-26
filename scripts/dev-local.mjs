// Runs the site against an in-memory backend. No Supabase account needed.
import { spawn } from 'node:child_process'

const env = { ...process.env, VITE_SUPABASE_URL: 'http://localhost:54329', VITE_SUPABASE_PUBLISHABLE_KEY: 'local' }
const children = [
  spawn(process.execPath, ['tests/support/server.mjs'], { stdio: 'inherit', env }),
  spawn(process.execPath, ['node_modules/vite/bin/vite.js', ...process.argv.slice(2)], { stdio: 'inherit', env }),
]
const stop = () => children.forEach((c) => c.kill())
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
children.forEach((c) => c.on('exit', stop))
