// kailashom.com on Cloudflare Workers (moved off Vercel 2026-11-28). The Vite
// build in dist/ is served as static assets with a single-page-app fallback;
// the two Vercel functions in api/ run here unchanged through a small adapter;
// vercel.json's redirects and headers are reproduced below.

import adminAuth from '../api/admin-auth.ts'
import adminVerify from '../api/admin-verify.ts'

const FUNCTIONS = { '/api/admin-auth': adminAuth, '/api/admin-verify': adminVerify }

const REDIRECTS = { '/index.html': '/', '/home': '/' }

const ALL = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'X-XSS-Protection': '1; mode=block',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'geolocation=(), microphone=(), camera=()',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
}
const BY_PATH = {
  '/sitemap.xml': { 'Content-Type': 'application/xml', 'Cache-Control': 'public, max-age=86400, s-maxage=86400' },
  '/robots.txt': { 'Content-Type': 'text/plain', 'Cache-Control': 'public, max-age=86400, s-maxage=86400' },
}

/** Runs a Vercel Node function `(req, res)` against a Fetch request. */
async function runVercelFunction(handler, request) {
  const url = new URL(request.url)
  const raw = request.method === 'GET' || request.method === 'HEAD' ? '' : await request.text()
  let body = raw || undefined
  if ((request.headers.get('content-type') || '').includes('application/json') && raw) {
    try {
      body = JSON.parse(raw)
    } catch {
      body = undefined
    }
  }
  const headers = Object.fromEntries(request.headers)
  headers['x-forwarded-for'] = request.headers.get('cf-connecting-ip') || headers['x-forwarded-for'] || ''
  const req = { method: request.method, url: url.pathname + url.search, headers, body: body ?? {}, query: Object.fromEntries(url.searchParams) }

  return new Promise((resolve, reject) => {
    let status = 200
    let done = false
    const out = new Headers()
    const finish = (b) => {
      if (done) return
      done = true
      resolve(new Response(b ?? null, { status, headers: out }))
    }
    const res = {
      status(code) {
        status = code
        return res
      },
      setHeader(k, v) {
        out.set(k, String(v))
        return res
      },
      getHeader(k) {
        return out.get(k)
      },
      send(b) {
        finish(b)
        return res
      },
      json(o) {
        out.set('Content-Type', 'application/json')
        finish(JSON.stringify(o))
        return res
      },
      end(b) {
        finish(b)
        return res
      },
    }
    Promise.resolve(handler(req, res))
      .then(() => finish(null))
      .catch(reject)
  })
}

function withHeaders(res, path) {
  const out = new Response(res.body, res)
  for (const [k, v] of Object.entries(ALL)) out.headers.set(k, v)
  for (const [k, v] of Object.entries(BY_PATH[path] || {})) out.headers.set(k, v)
  return out
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)

    const fn = FUNCTIONS[url.pathname]
    if (fn) {
      try {
        return withHeaders(await runVercelFunction(fn, request), url.pathname)
      } catch (e) {
        console.error(`[api] ${url.pathname}: ${e && e.message}`)
        return withHeaders(new Response(JSON.stringify({ error: 'server error' }), { status: 500 }), url.pathname)
      }
    }

    const to = REDIRECTS[url.pathname]
    if (to) return Response.redirect(new URL(to, url).toString(), 308)

    return withHeaders(await env.ASSETS.fetch(request), url.pathname)
  },
}
