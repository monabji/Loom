// Aggregated statistics for the analytics dashboard.
export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const headers = { 'content-type': 'application/json', 'cache-control': 'no-store' };

  if (env.DASHBOARD_KEY) {
    const key = url.searchParams.get('key') || request.headers.get('x-dashboard-key');
    if (key !== env.DASHBOARD_KEY) {
      return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401, headers });
    }
  }

  const days = Math.min(Math.max(Number.parseInt(url.searchParams.get('days'), 10) || 30, 1), 365);
  const since = new Date(Date.now() - days * 86400000).toISOString();
  const db = env.DB;

  const [totals, daily, pages, targets, sources, countries] = await db.batch([
    db
      .prepare(
        `SELECT
           SUM(CASE WHEN kind = 'view' THEN 1 ELSE 0 END) AS views,
           SUM(CASE WHEN kind = 'click' THEN 1 ELSE 0 END) AS clicks,
           COUNT(DISTINCT session) AS visitors
         FROM events WHERE ts >= ?`,
      )
      .bind(since),
    db
      .prepare(
        `SELECT substr(ts, 1, 10) AS day,
           SUM(CASE WHEN kind = 'view' THEN 1 ELSE 0 END) AS views,
           SUM(CASE WHEN kind = 'click' THEN 1 ELSE 0 END) AS clicks,
           COUNT(DISTINCT session) AS visitors
         FROM events WHERE ts >= ? GROUP BY day ORDER BY day`,
      )
      .bind(since),
    db
      .prepare(
        `SELECT path, COUNT(*) AS n FROM events
         WHERE kind = 'view' AND ts >= ? GROUP BY path ORDER BY n DESC LIMIT 20`,
      )
      .bind(since),
    db
      .prepare(
        `SELECT target, COUNT(*) AS n FROM events
         WHERE kind = 'click' AND target IS NOT NULL AND ts >= ?
         GROUP BY target ORDER BY n DESC LIMIT 20`,
      )
      .bind(since),
    db
      .prepare(
        `SELECT referrer, COUNT(*) AS n FROM events
         WHERE kind = 'view' AND referrer IS NOT NULL AND ts >= ?
         GROUP BY referrer ORDER BY n DESC LIMIT 20`,
      )
      .bind(since),
    db
      .prepare(
        `SELECT country, COUNT(*) AS n FROM events
         WHERE kind = 'view' AND country IS NOT NULL AND ts >= ?
         GROUP BY country ORDER BY n DESC LIMIT 20`,
      )
      .bind(since),
  ]);

  const row = totals.results[0] || {};
  return new Response(
    JSON.stringify({
      days,
      since,
      totals: {
        views: row.views || 0,
        clicks: row.clicks || 0,
        visitors: row.visitors || 0,
      },
      daily: daily.results,
      pages: pages.results,
      targets: targets.results,
      sources: sources.results,
      countries: countries.results,
    }),
    { headers },
  );
}
