// 本地 SQLite 数据库封装（Capacitor SQLite）
// 离线优先：UI 直接读写这里，同步引擎负责与云端对齐

import { CapacitorSQLite, SQLiteConnection, SQLiteDBConnection } from '@capacitor-community/sqlite'
import { Capacitor } from '@capacitor/core'
import { DB_NAME } from '../config'

let sqlite: SQLiteConnection | null = null
let opening: Promise<SQLiteDBConnection> | undefined
let db: SQLiteDBConnection | null = null

export async function getDb(): Promise<SQLiteDBConnection> {
  if (db) return db
  opening ??= openDatabase().finally(() => { opening = undefined })
  return opening
}

async function openDatabase() {
  let connection: SQLiteDBConnection
  if (!Capacitor.isNativePlatform()) {
    if (import.meta.env.DEV) connection = await (await import('./webPreview')).openPreview()
    else throw new Error('请安装 Android 版妈我东西呢')
  } else {
    sqlite ??= new SQLiteConnection(CapacitorSQLite)
    await sqlite.checkConnectionsConsistency()
    connection = (await sqlite.isConnection(DB_NAME, false)).result
      ? await sqlite.retrieveConnection(DB_NAME, false)
      : await sqlite.createConnection(DB_NAME, false, 'no-encryption', 1, false)
    await connection.open()
  }
  await initSchema(connection)
  db = connection
  return connection
}

async function initSchema(d: SQLiteDBConnection) {
  await d.execute(`
    CREATE TABLE IF NOT EXISTS households (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      owner_id TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      deleted INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS members (
      id TEXT PRIMARY KEY,
      household_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL,
      display_name TEXT,
      invited_email TEXT,
      joined_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      deleted INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS properties (
      id TEXT PRIMARY KEY,
      household_id TEXT NOT NULL,
      name TEXT NOT NULL,
      sort INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      deleted INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS rooms (
      id TEXT PRIMARY KEY,
      household_id TEXT NOT NULL,
      property_id TEXT NOT NULL,
      name TEXT NOT NULL,
      sort INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      deleted INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS items (
      id TEXT PRIMARY KEY,
      household_id TEXT NOT NULL,
      property_id TEXT NOT NULL,
      room_id TEXT NOT NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      qty INTEGER NOT NULL DEFAULT 1,
      unit TEXT NOT NULL DEFAULT '个',
      purchased_at INTEGER,
      expires_at INTEGER,
      note TEXT,
      brand TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      deleted INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_items_room ON items(room_id, deleted);
    CREATE INDEX IF NOT EXISTS idx_items_updated ON items(updated_at);
    CREATE TABLE IF NOT EXISTS find_drafts (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT NOT NULL UNIQUE,
      household_id TEXT NOT NULL,
      name TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      remind_at INTEGER NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('reminding','missing'))
    );
    CREATE INDEX IF NOT EXISTS find_drafts_order ON find_drafts(household_id,status,remind_at);
    CREATE TABLE IF NOT EXISTS item_photos (
      id TEXT PRIMARY KEY,
      household_id TEXT NOT NULL,
      item_id TEXT NOT NULL,
      local_path TEXT,
      remote_path TEXT,
      sync_state INTEGER NOT NULL DEFAULT 0,
      sort INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      deleted INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_photos_item ON item_photos(item_id, deleted);
    CREATE TABLE IF NOT EXISTS item_events (
      id TEXT PRIMARY KEY, household_id TEXT NOT NULL, item_id TEXT NOT NULL,
      actor_id TEXT, updated_at INTEGER NOT NULL, kind INTEGER NOT NULL, body TEXT NOT NULL,
      synced INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS item_history ON item_events(item_id,updated_at);
    CREATE INDEX IF NOT EXISTS item_pending ON item_events(synced,household_id);
    CREATE TABLE IF NOT EXISTS outbox (
      op_id TEXT PRIMARY KEY,
      table_name TEXT NOT NULL,
      op TEXT NOT NULL,
      payload TEXT NOT NULL,
      retries INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sync_cursors (
      table_name TEXT PRIMARY KEY,
      last_pulled_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT
    );
  `)
  // 已安装的旧版本补充云端所有者字段。
  const columns = await d.query("PRAGMA table_info(households)")
  if (!columns.values?.some(c => c.name === 'owner_id')) {
    await d.run('ALTER TABLE households ADD COLUMN owner_id TEXT')
  }
}

// ===== 通用查询助手 =====

export async function q<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  const d = await getDb()
  const r = await d.query(sql, params)
  return (r.values ?? []) as T[]
}

export async function run(sql: string, params: unknown[] = []): Promise<void> {
  const d = await getDb()
  await d.run(sql, params)
}

export async function closeDb() {
  if (db && Capacitor.isNativePlatform()) {
    await db.close()
    db = null
  }
}
