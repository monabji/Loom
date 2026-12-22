// Restricts the analytics dashboard and its API to the owner.
// Set DASHBOARD_KEY on the Pages project to enable the lock; without it the dashboard is open.
const PROTECTED = /^\/(dashboard(\.|$)|api\/stats$)/;

function unauthorized() {
  return new Response('Authentication required.', {
    status: 401,
    headers: {
      'www-authenticate': 'Basic realm="Loom analytics", charset="UTF-8"',
      'cache-control': 'no-store',
    },
  });
}

function equal(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let index = 0; index < a.length; index += 1) diff |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return diff === 0;
}

export async function onRequest({ request, env, next }) {
  if (!env.DASHBOARD_KEY || !PROTECTED.test(new URL(request.url).pathname)) return next();

  const header = request.headers.get('authorization') || '';
  if (header.startsWith('Basic ')) {
    try {
      const decoded = atob(header.slice(6));
      const password = decoded.slice(decoded.indexOf(':') + 1);
      if (equal(password, env.DASHBOARD_KEY)) return next();
    } catch {}
  }
  return unauthorized();
}
