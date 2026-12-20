// Records a pageview or click. Stores no IP addresses, cookies, or user agents.
const BOT = /bot|crawl|spider|slurp|curl|wget|python|headless|lighthouse|pingdom|monitor|preview|facebookexternalhit|http-client|scrapy/i;

function clean(value, max) {
  if (typeof value !== 'string') return null;
  const text = value.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return text ? text.slice(0, max) : null;
}

function referrerHost(value) {
  const text = clean(value, 300);
  if (!text) return null;
  try {
    return new URL(text).hostname.slice(0, 120);
  } catch {
    return null;
  }
}

export async function onRequestPost({ request, env }) {
  const userAgent = request.headers.get('user-agent') || '';
  if (!userAgent || BOT.test(userAgent)) return new Response(null, { status: 204 });

  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) return new Response(null, { status: 204 });

  let body;
  try {
    body = await request.json();
  } catch {
    return new Response(null, { status: 204 });
  }
  if (!body || typeof body !== 'object') return new Response(null, { status: 204 });

  const kind = body.kind === 'view' || body.kind === 'click' ? body.kind : null;
  const path = clean(body.path, 200);
  if (!kind || !path || path.startsWith('/api/') || path.startsWith('/dashboard')) {
    return new Response(null, { status: 204 });
  }

  const target = kind === 'click' ? clean(body.target, 120) : null;
  const session = clean(body.session, 64);

  await env.DB.prepare(
    'INSERT INTO events (kind, path, target, referrer, country, session) VALUES (?, ?, ?, ?, ?, ?)',
  )
    .bind(kind, path, target, referrerHost(body.referrer), request.cf?.country || null, session)
    .run();

  return new Response(null, { status: 204 });
}
