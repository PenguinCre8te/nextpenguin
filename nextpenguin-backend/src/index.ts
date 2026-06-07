import { Hono } from 'hono';
import { cors } from 'hono/cors';
import Papa from 'papaparse';

type Bindings = {
  DB: D1Database;
  ADMIN_SECRET: string;
};

const app = new Hono<{ Bindings: Bindings }>();

// Apply CORS middleware globally
app.use('*', cors({
  origin: '*',
  allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowHeaders: ['Content-Type', 'Authorization'],
  exposeHeaders: ['Content-Length'],
  maxAge: 600,
}));

// SEARCH ENDPOINT
app.get('/search', async (c) => {
  const lat = parseFloat(c.req.query('lat') || '');
  const lng = parseFloat(c.req.query('lng') || '');
  
  if (isNaN(lat) || isNaN(lng)) {
    return c.json({ error: 'Valid lat and lng query parameters are required.' }, 400);
  }

  const radius = parseFloat(c.req.query('radius') || '0.0045');
  const minLat = lat - radius;
  const maxLat = lat + radius;
  const minLng = lng - radius;
  const maxLng = lng + radius;

  try {
    const { results } = await c.env.DB.prepare(`
      SELECT 
        stop_id as stopId,
        company_code as companyCode,
        route_name_e as routeNameE,
        stop_name_c as stopNameC,
        stop_name_e as stopNameE,
        lat,
        lng,
        stop_pick_drop as stopPickDrop,
        route_seq as routeSeq,
        stop_seq as stopSeq
      FROM transit_stops
      WHERE lat BETWEEN ? AND ?
        AND lng BETWEEN ? AND ?
      ORDER BY (lat - ?) * (lat - ?) + (lng - ?) * (lng - ?) ASC
      LIMIT 200
    `)
    .bind(minLat, maxLat, minLng, maxLng, lat, lat, lng, lng)
    .all();

    return c.json({ success: true, data: results });
  } catch (err: any) {
    return c.json({ success: false, error: err.message }, 500);
  }
});

// Helper: Parse CSV
async function parseCSV(url: string) {
  const res = await fetch(url);
  const text = await res.text();
  return new Promise<any[]>((resolve) => {
    Papa.parse(text, {
      header: true,
      skipEmptyLines: true,
      complete: (results) => resolve(results.data as any[])
    });
  });
}

// SYNC ENDPOINT
// SYNC ENDPOINT (Optimized)
app.post('/sync', async (c) => {
  const authHeader = c.req.header('Authorization');
  if (authHeader !== 'Bearer refreshdatabaseeee') {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  try {
    // 1. Clear database in one go
    await c.env.DB.prepare('DELETE FROM transit_stops').run();
    let totalInserted = 0;

    // 2. Helper to batch items
    const executeBatch = async (statements: D1PreparedStatement[]) => {
      if (statements.length === 0) return;
      await c.env.DB.batch(statements);
      totalInserted += statements.length;
    };

    // --- Ingest GeoJSON ---
    const targets = [
      'https://static.data.gov.hk/td/routes-fares-geojson/JSON_BUS.json',
      'https://static.data.gov.hk/td/routes-fares-geojson/JSON_GMB.json',
      'https://static.data.gov.hk/td/routes-fares-geojson/JSON_FERRY.json',
      'https://static.data.gov.hk/td/routes-fares-geojson/JSON_PTRAM.json',
      'https://static.data.gov.hk/td/routes-fares-geojson/JSON_TRAM.json'
    ];

    for (const url of targets) {
      const response = await fetch(url);
      if (!response.ok) continue;
      const payload: any = await response.json();
      const features = payload.features || [];
      
      let batch: D1PreparedStatement[] = [];
      const stmt = c.env.DB.prepare(`INSERT INTO transit_stops (route_id, company_code, route_name_e, route_type, route_seq, stop_seq, stop_id, stop_pick_drop, stop_name_c, stop_name_e, lat, lng) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);

      for (const f of features) {
        if (f.geometry?.type !== 'Point' || f.properties?.companyCode?.toLowerCase() === 'kmb') continue;
        const [lng, lat] = f.geometry.coordinates || [0, 0];
        if (lat === 0 || lng === 0) continue;
        
        batch.push(stmt.bind(f.properties.routeId ?? null, f.properties.companyCode ?? '', f.properties.routeNameE ?? f.properties.routeNameC ?? '', f.properties.routeType ?? null, f.properties.routeSeq ?? null, f.properties.stopSeq ?? null, f.properties.stopId ?? null, f.properties.stopPickDrop ?? null, f.properties.stopNameC ?? '', f.properties.stopNameE ?? '', lat, lng));
        if (batch.length >= 500) { await executeBatch(batch); batch = []; }
      }
      await executeBatch(batch);
    }

    // --- Ingest MTR & Light Rail (CSV) ---
    for (const [key, url] of Object.entries({ mtr: extraTargets.mtr, lightrail: extraTargets.lightrail })) {
      const data = await parseCSV(url);
      let batch: D1PreparedStatement[] = [];
      const stmt = c.env.DB.prepare(`INSERT INTO transit_stops (route_id, company_code, route_name_e, route_seq, stop_seq, stop_id, stop_name_c, stop_name_e) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
      
      for (const row of data) {
        batch.push(stmt.bind(row['Line Code'], key, row['English Name'], row['Direction'] ?? row['Sequence'], row['Sequence'], row['Station ID'] ?? row['Stop ID'], row['Chinese Name'], row['English Name']));
        if (batch.length >= 500) { await executeBatch(batch); batch = []; }
      }
      await executeBatch(batch);
    }

    // --- Ingest KMB ---
    const kmbRes = await fetch(extraTargets.kmb);
    const kmbJson = await kmbRes.json();
    let batch: D1PreparedStatement[] = [];
    const stmt = c.env.DB.prepare(`INSERT INTO transit_stops (stop_id, company_code, stop_name_c, stop_name_e, lat, lng) VALUES (?, 'kmb', ?, ?, ?, ?)`);
    
    for (const stop of kmbJson.data) {
      batch.push(stmt.bind(stop.stop, stop.name_tc, stop.name_en, parseFloat(stop.lat), parseFloat(stop.long)));
      if (batch.length >= 500) { await executeBatch(batch); batch = []; }
    }
    await executeBatch(batch);

    return c.json({ success: true, message: `Synced ${totalInserted} stops.` });
  } catch (err: any) {
    return c.json({ success: false, error: err.message }, 500);
  }
});

export default app;
