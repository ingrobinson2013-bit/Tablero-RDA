// ============================================================
// NODIA OPS™ — GCP PostgreSQL 17 Data Access Layer (Clean Architecture)
// Replaces Supabase SDK with direct pg Pool over Cloud Run Direct VPC Egress.
// ============================================================

import pg from 'pg';

const { Pool, types } = pg;

// Keep JSON output identical to the frontend's expectations:
// NUMERIC -> JS number, BIGINT -> JS integer, DATE -> 'YYYY-MM-DD' string (no TZ shift)
types.setTypeParser(1700, (v) => (v === null ? 0 : parseFloat(v)));
types.setTypeParser(20, (v) => (v === null ? 0 : parseInt(v, 10)));
types.setTypeParser(1082, (v) => v);

export const ALL_COLUMNS = [
  'id',
  'fecha_reporte',
  'hora',
  'fecha',
  'week_key',
  'nombre_cliente',
  'telefono',
  'email',
  'tipo_identificacion',
  'nro_identificacion',
  'numero_guia',
  'estatus',
  'tipo_envio',
  'departamento_destino',
  'ciudad_destino',
  'direccion',
  'notas',
  'transportadora',
  'total_orden',
  'ganancia',
  'precio_flete',
  'costo_devolucion_flete',
  'comision',
  'pct_comision',
  'precio_proveedor',
  'precio_proveedor_x_cantidad',
  'producto_id',
  'sku',
  'variacion_id',
  'producto',
  'variacion',
  'cantidad',
  'novedad',
  'fue_solucionada_novedad',
  'hora_novedad',
  'fecha_novedad',
  'solucion',
  'hora_solucion',
  'fecha_solucion',
  'observacion',
  'hora_ultimo_movimiento',
  'fecha_ultimo_movimiento',
  'ultimo_movimiento',
  'concepto_ultimo_movimiento',
  'ubicacion_ultimo_movimiento',
  'vendedor',
  'tipo_tienda',
  'tienda',
  'id_orden_tienda',
  'numero_pedido_tienda',
  'tags',
  'fecha_guia_generada',
  'contador_indemnizaciones',
  'concepto_ultima_indemnizacion',
  'historial_gestion',
  'estado_gestion',
  'uploaded_at',
  'upload_batch',
];

const VALID_COL_SET = new Set(ALL_COLUMNS);

export const DATE_COLUMNS = new Set([
  'fecha_reporte',
  'fecha',
  'fecha_novedad',
  'fecha_solucion',
  'fecha_ultimo_movimiento',
  'fecha_guia_generada',
]);

export const NUMERIC_COLUMNS = new Set([
  'total_orden',
  'ganancia',
  'precio_flete',
  'costo_devolucion_flete',
  'comision',
  'pct_comision',
  'precio_proveedor',
  'precio_proveedor_x_cantidad',
]);

export const INT_COLUMNS = new Set([
  'cantidad',
  'contador_indemnizaciones',
]);

export const TIMESTAMPTZ_COLUMNS = new Set(['uploaded_at']);

export const PRESERVE_IF_EMPTY_ON_CONFLICT = new Set([
  'tags',
  'historial_gestion',
  'estado_gestion',
  'departamento_destino',
  'direccion',
  'novedad',
  'solucion',
  'observacion',
]);

/**
 * Sanitizes a column value to prevent PostgreSQL type errors (e.g. "" in DATE columns).
 */
export function sanitizeValue(col, val) {
  if (DATE_COLUMNS.has(col)) {
    if (val === null || val === undefined || val === '') return null;
    if (val instanceof Date) {
      return Number.isNaN(val.getTime()) ? null : val.toISOString().slice(0, 10);
    }
    const candidate = String(val).trim().slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(candidate) ? candidate : null;
  }

  if (TIMESTAMPTZ_COLUMNS.has(col)) {
    if (!val) return new Date().toISOString();
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
  }

  if (NUMERIC_COLUMNS.has(col)) {
    if (val === null || val === undefined || val === '') return 0;
    const n = Number(val);
    return Number.isFinite(n) ? n : 0;
  }

  if (INT_COLUMNS.has(col)) {
    const n = parseInt(val, 10);
    return Number.isFinite(n) ? n : col === 'cantidad' ? 1 : 0;
  }

  return val === null || val === undefined ? '' : String(val);
}

/**
 * Returns the singleton pg.Pool configured from DB_URL / DATABASE_URL.
 */
export function getPool() {
  if (globalThis.__nodiaOpsPgPool) {
    return globalThis.__nodiaOpsPgPool;
  }

  const rawUrl = (process.env.DB_URL || process.env.DATABASE_URL || '').trim();
  if (!rawUrl) {
    throw new Error('DB_URL / DATABASE_URL env var not configured');
  }

  const u = new URL(rawUrl);
  const sslMode = (u.searchParams.get('sslmode') || 'require').toLowerCase();

  // Explicit ssl object prevents pg-connection-string from rejecting self-signed internal VPC certs
  const pool = new Pool({
    host: u.hostname,
    port: Number(u.port || 5432),
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: u.pathname.replace(/^\//, ''),
    max: 5,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
    ssl: sslMode === 'disable' ? false : { rejectUnauthorized: false },
  });

  globalThis.__nodiaOpsPgPool = pool;
  return pool;
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS dropi_orders (
  id TEXT PRIMARY KEY,
  fecha_reporte DATE,
  hora TEXT DEFAULT '',
  fecha DATE,
  week_key TEXT DEFAULT '',
  nombre_cliente TEXT DEFAULT '',
  telefono TEXT DEFAULT '',
  email TEXT DEFAULT '',
  tipo_identificacion TEXT DEFAULT '',
  nro_identificacion TEXT DEFAULT '',
  numero_guia TEXT DEFAULT '',
  estatus TEXT DEFAULT '',
  tipo_envio TEXT DEFAULT '',
  departamento_destino TEXT DEFAULT '',
  ciudad_destino TEXT DEFAULT '',
  direccion TEXT DEFAULT '',
  notas TEXT DEFAULT '',
  transportadora TEXT DEFAULT '',
  total_orden NUMERIC(12,2) DEFAULT 0,
  ganancia NUMERIC(12,2) DEFAULT 0,
  precio_flete NUMERIC(12,2) DEFAULT 0,
  costo_devolucion_flete NUMERIC(12,2) DEFAULT 0,
  comision NUMERIC(12,2) DEFAULT 0,
  pct_comision NUMERIC(8,4) DEFAULT 0,
  precio_proveedor NUMERIC(12,2) DEFAULT 0,
  precio_proveedor_x_cantidad NUMERIC(12,2) DEFAULT 0,
  producto_id TEXT DEFAULT '',
  sku TEXT DEFAULT '',
  variacion_id TEXT DEFAULT '',
  producto TEXT DEFAULT '',
  variacion TEXT DEFAULT '',
  cantidad INTEGER DEFAULT 1,
  novedad TEXT DEFAULT '',
  fue_solucionada_novedad TEXT DEFAULT '',
  hora_novedad TEXT DEFAULT '',
  fecha_novedad DATE,
  solucion TEXT DEFAULT '',
  hora_solucion TEXT DEFAULT '',
  fecha_solucion DATE,
  observacion TEXT DEFAULT '',
  hora_ultimo_movimiento TEXT DEFAULT '',
  fecha_ultimo_movimiento DATE,
  ultimo_movimiento TEXT DEFAULT '',
  concepto_ultimo_movimiento TEXT DEFAULT '',
  ubicacion_ultimo_movimiento TEXT DEFAULT '',
  vendedor TEXT DEFAULT '',
  tipo_tienda TEXT DEFAULT '',
  tienda TEXT DEFAULT '',
  id_orden_tienda TEXT DEFAULT '',
  numero_pedido_tienda TEXT DEFAULT '',
  tags TEXT DEFAULT '',
  fecha_guia_generada DATE,
  contador_indemnizaciones INTEGER DEFAULT 0,
  concepto_ultima_indemnizacion TEXT DEFAULT '',
  historial_gestion TEXT DEFAULT '',
  estado_gestion TEXT DEFAULT '',
  uploaded_at TIMESTAMPTZ DEFAULT now(),
  upload_batch TEXT DEFAULT ''
);

ALTER TABLE dropi_orders ADD COLUMN IF NOT EXISTS historial_gestion TEXT DEFAULT '';
ALTER TABLE dropi_orders ADD COLUMN IF NOT EXISTS estado_gestion TEXT DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_dropi_estatus ON dropi_orders (estatus);
CREATE INDEX IF NOT EXISTS idx_dropi_fecha ON dropi_orders (fecha);
CREATE INDEX IF NOT EXISTS idx_dropi_fecha_reporte ON dropi_orders (fecha_reporte);
CREATE INDEX IF NOT EXISTS idx_dropi_week_key ON dropi_orders (week_key);
CREATE INDEX IF NOT EXISTS idx_dropi_ciudad ON dropi_orders (ciudad_destino);
CREATE INDEX IF NOT EXISTS idx_dropi_transportadora ON dropi_orders (transportadora);
CREATE INDEX IF NOT EXISTS idx_dropi_sku ON dropi_orders (sku);

CREATE TABLE IF NOT EXISTS crm_lead_cards (
  id TEXT PRIMARY KEY,
  tags TEXT DEFAULT '',
  estado_gestion TEXT DEFAULT '',
  historial_gestion TEXT DEFAULT '',
  archived BOOLEAN DEFAULT FALSE,
  updated_at TIMESTAMPTZ DEFAULT now()
);
`;

/**
 * Ensures the dropi_orders table and indexes exist in GCP PostgreSQL 17 once per cold start.
 */
export async function ensureDropiSchema() {
  if (globalThis.__nodiaOpsSchemaReady) {
    return globalThis.__nodiaOpsSchemaReady;
  }

  const initPromise = (async () => {
    const pool = getPool();
    await pool.query(SCHEMA_SQL);
    return true;
  })().catch((err) => {
    globalThis.__nodiaOpsSchemaReady = null;
    throw err;
  });

  globalThis.__nodiaOpsSchemaReady = initPromise;
  return initPromise;
}

/**
 * Executes a parameterized query after guaranteeing schema readiness.
 */
export async function query(text, params = []) {
  await ensureDropiSchema();
  return getPool().query(text, params);
}

/**
 * Performs batched parameterized multi-row upserts into dropi_orders while preserving non-empty CRM/note fields.
 */
export async function upsertDropiOrders(records, { batchSize = 100 } = {}) {
  const validRecords = (Array.isArray(records) ? records : []).filter(
    (r) => r && r.id !== undefined && r.id !== null && String(r.id).trim() !== ''
  );

  if (!validRecords.length) {
    return { inserted: 0, errors: [] };
  }

  await ensureDropiSchema();
  const client = await getPool().connect();
  let inserted = 0;
  const errors = [];

  try {
    for (let i = 0; i < validRecords.length; i += batchSize) {
      const batch = validRecords.slice(i, i + batchSize);
      const colSet = new Set(['id', 'uploaded_at']);

      for (const rec of batch) {
        for (const key of Object.keys(rec)) {
          if (VALID_COL_SET.has(key)) {
            colSet.add(key);
          }
        }
      }

      const cols = Array.from(colSet);
      const values = [];
      const rowPlaceholders = [];
      let paramIdx = 1;

      for (const rec of batch) {
        const placeholders = [];
        for (const col of cols) {
          values.push(sanitizeValue(col, rec[col]));
          placeholders.push(`$${paramIdx++}`);
        }
        rowPlaceholders.push(`(${placeholders.join(', ')})`);
      }

      const updateClauses = cols
        .filter((c) => c !== 'id')
        .map((c) => {
          if (PRESERVE_IF_EMPTY_ON_CONFLICT.has(c)) {
            return `"${c}" = COALESCE(NULLIF(EXCLUDED."${c}", ''), dropi_orders."${c}")`;
          }
          return `"${c}" = EXCLUDED."${c}"`;
        });

      const sql = `
        INSERT INTO dropi_orders (${cols.map((c) => `"${c}"`).join(', ')})
        VALUES ${rowPlaceholders.join(', ')}
        ON CONFLICT (id) DO UPDATE SET ${updateClauses.join(', ')}
      `;

      try {
        await client.query(sql, values);
        inserted += batch.length;
      } catch (err) {
        console.error(`[NODIA OPS PG] Error lote ${i}:`, err.message);
        errors.push({ batch: i, error: err.message });
      }
    }
  } finally {
    client.release();
  }

  return { inserted, errors };
}
