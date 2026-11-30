/* The database: one table of entries, photo included, and one small table of settings.
   Replit's Postgres gives the app DATABASE_URL.  The tables are made on start if they are not there. */

import pg from 'pg';

pg.types.setTypeParser(20, v => Number(v));        // BIGINT timestamps and counters come back as numbers

const url = process.env.DATABASE_URL;
export const pool = url ? new pg.Pool({ connectionString: url, max: 8, idleTimeoutMillis: 30000,
  ssl: /sslmode=require/.test(url) || /neon\.tech|\.replit\./.test(url) ? { rejectUnauthorized: false } : undefined }) : null;

export const VISIBLE = 0, HIDDEN = 1, REMOVED = 2;

export async function init(){
  if (!pool) throw new Error('DATABASE_URL is not set. Add a PostgreSQL database to this app.');
  await pool.query(`
    CREATE TABLE IF NOT EXISTS entries (
      seq        BIGSERIAL PRIMARY KEY,
      id         TEXT NOT NULL UNIQUE,
      member_id  TEXT UNIQUE,            -- who made it; NULL only for sample people added by an organiser
      email      TEXT,                   -- shown to organisers only, never sent to the wall
      name       TEXT NOT NULL,
      commitment TEXT NOT NULL,
      vertical   TEXT NOT NULL,
      thumb      BYTEA,
      photo      BYTEA,
      state      SMALLINT NOT NULL DEFAULT 0,
      created    BIGINT NOT NULL,
      updated    BIGINT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS entries_updated ON entries (updated, id);
    CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT NOT NULL);
  `);
}

export const q = (text, params) => pool.query(text, params);
export async function isOpen(){ const r = await q("SELECT v FROM settings WHERE k = 'open'"); return !r.rows.length || r.rows[0].v !== '0'; }
