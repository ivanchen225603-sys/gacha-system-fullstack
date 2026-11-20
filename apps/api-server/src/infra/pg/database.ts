/**
 * PostgreSQL 连接池与迁移。
 *
 * BIGINT（OID 20）默认被 node-pg 解析成字符串；本项目投影列里的时间戳/金额都在
 * Number 安全范围内，统一转成 number，避免"1200" + 160 这类拼接错误。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import pg from 'pg'

pg.types.setTypeParser(20, (value: string) => Number(value))

export type PgPool = pg.Pool
export type PgClient = pg.PoolClient

export function createPool(connectionString: string, max = 20): pg.Pool {
  const pool = new pg.Pool({
    connectionString,
    max,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    application_name: `aichar-api-${process.pid}`,
  })
  // 空闲连接被服务端断开时 pool 会 emit error；不监听会让进程崩溃
  pool.on('error', (error) => {
    console.error('[pg] idle client error:', error.message)
  })
  return pool
}

export const SCHEMA_FILE = resolve(dirname(fileURLToPath(import.meta.url)), '../../../deploy/schema.pg.sql')

/** 应用 deploy/schema.pg.sql（全部 IF NOT EXISTS，可重复执行）；用 advisory 锁防多实例同时迁移 */
export async function migrate(pool: pg.Pool, file = SCHEMA_FILE): Promise<void> {
  const sql = readFileSync(file, 'utf8')
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('aichar:migrate', 0))")
    await client.query(sql)
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw error
  } finally {
    client.release()
  }
}
