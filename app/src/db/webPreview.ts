// Development only. Run the same SQLite statements as Android, in memory.
import type { SQLiteDBConnection } from '@capacitor-community/sqlite'
// @ts-expect-error sql.js ships without type declarations
import initSqlJs from 'sql.js'
import wasm from 'sql.js/dist/sql-wasm.wasm?url'

export async function openPreview(): Promise<SQLiteDBConnection> {
  const SQL = await initSqlJs({ locateFile: () => wasm })
  const db = new SQL.Database()
  const run = (s: string, v: unknown[] = []) => db.run(s, v)
  return {
    execute: (s:string) => db.exec(s), run,
    query(s: string, v: unknown[]) {
      const stmt = db.prepare(s, v)
      const values = []
      try { while (stmt.step()) values.push(stmt.getAsObject()) }
      finally { stmt.free() }
      return { values }
    },
    executeSet(set: {statement: string; values: unknown[]}[]) {
      run('BEGIN')
      try {
        for (const s of set) run(s.statement, s.values)
        run('COMMIT')
      } catch (e) { run('ROLLBACK'); throw e }
    },
  } as unknown as SQLiteDBConnection
}

