// A small stand-in for Supabase, used by `npm run dev:local` and the end-to-end tests.
// It runs the real migrations on real Postgres (WASM). Data is in memory and disappears on exit.
import { createHmac, randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { WebSocketServer } from 'ws'
import { addUser, callRpc, createDatabase } from './database.ts'

const port = Number(process.env.PORT ?? 54329)
const db = await createDatabase({ seed: true })
await addUser(db, 'owner@example.com', 'owner', 'password123')
await addUser(db, 'scores@example.com', 'scorekeeper', 'password123')
await addUser(db, 'visitor@example.com', null, 'password123')

const b64 = (v) => Buffer.from(JSON.stringify(v)).toString('base64url')
const secret = randomUUID()
const sign = (body) => createHmac('sha256', secret).update(body).digest('base64url')
function issue(user) {
  const exp = Math.floor(Date.now() / 1000) + 86400
  const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, email: user.email, role: 'authenticated', aud: 'authenticated', exp })}`
  const access_token = `${body}.${sign(body)}`
  return { access_token, token_type: 'bearer', expires_in: 86400, expires_at: exp, refresh_token: access_token, user: publicUser(user) }
}
const publicUser = (u) => ({ id: u.id, email: u.email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() })
function verify(token = '') {
  const [h, p, s] = token.split('.')
  if (!s || sign(`${h}.${p}`) !== s) return null
  return JSON.parse(Buffer.from(p, 'base64url').toString())
}

const http = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://local')
  const send = (status, body) => {
    res.writeHead(status, {
      'content-type': 'application/json', 'access-control-allow-origin': '*',
      'access-control-allow-headers': req.headers['access-control-request-headers'] ?? '*',
      'access-control-allow-methods': 'GET,POST,PUT,OPTIONS',
    })
    res.end(body === undefined ? '' : JSON.stringify(body))
  }
  if (req.method === 'OPTIONS') return send(204)
  let raw = ''
  for await (const chunk of req) raw += chunk
  const body = raw ? JSON.parse(raw) : {}
  const claims = verify(req.headers.authorization?.replace('Bearer ', ''))
  try {
    if (url.pathname === '/health') return send(200, { ok: true })
    if (url.pathname === '/auth/v1/token') {
      const email = url.searchParams.get('grant_type') === 'password' ? body.email : verify(body.refresh_token)?.email
      const { rows } = await db.query('select * from auth.users where email = $1', [email ?? ''])
      if (!rows[0] || (body.password !== undefined && rows[0].password !== body.password)) {
        return send(400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' })
      }
      return send(200, issue(rows[0]))
    }
    if (url.pathname === '/auth/v1/logout') return send(204)
    if (url.pathname === '/auth/v1/user') {
      if (!claims) return send(401, { msg: 'Not signed in' })
      if (req.method === 'PUT') await db.query('update auth.users set password = $1 where id = $2', [body.password, claims.sub])
      return send(200, publicUser({ id: claims.sub, email: claims.email }))
    }
    const rpc = url.pathname.match(/^\/rest\/v1\/rpc\/(\w+)$/)
    if (rpc) {
      const before = await stamps()
      const result = await callRpc(db, claims ? { role: 'authenticated', userId: claims.sub } : { role: 'anon' }, rpc[1], body)
      send(200, result)
      return announce(before)
    }
    send(404, { message: 'Not found' })
  } catch (e) {
    send(400, { code: e.code ?? 'XX000', message: e.message, hint: e.hint ?? null, details: null })
  }
})

const stamps = async () =>
  new Map((await db.query('select id, updated_at, published from public.tournaments')).rows.map((r) => [r.id, r]))

// Realtime: the subset of Supabase's protocol needed for postgres_changes on `tournaments`.
const subscribers = new Map()
async function announce(before) {
  for (const [id, row] of await stamps()) {
    if (!row.published || +before.get(id)?.updated_at === +row.updated_at) continue
    const data = { schema: 'public', table: 'tournaments', type: 'UPDATE', commit_timestamp: new Date().toISOString(), columns: [], record: { id }, old_record: {}, errors: null }
    for (const [ws, topic] of subscribers) ws.send(JSON.stringify([null, null, topic, 'postgres_changes', { ids: [1], data }]))
  }
}
new WebSocketServer({ server: http }).on('connection', (ws) => {
  ws.on('close', () => subscribers.delete(ws))
  ws.on('message', (raw) => {
    const [joinRef, ref, topic, event, payload] = JSON.parse(raw)
    const response = {}
    if (event === 'phx_join') {
      subscribers.set(ws, topic)
      response.postgres_changes = payload.config.postgres_changes.map((c, i) => ({ id: i + 1, ...c }))
    }
    if (event === 'phx_leave') subscribers.delete(ws)
    ws.send(JSON.stringify([joinRef, ref, topic, 'phx_reply', { status: 'ok', response }]))
  })
})
http.listen(port, () => console.log(`Local backend on http://localhost:${port}\n  owner@example.com / password123\n  scores@example.com / password123`))
