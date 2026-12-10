import { NextResponse } from 'next/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  const report: any = {
    env: {
      DATABASE_URI: Boolean(process.env.DATABASE_URI),
      PAYLOAD_SECRET: Boolean(process.env.PAYLOAD_SECRET),
      NEXT_PUBLIC_SERVER_URL: process.env.NEXT_PUBLIC_SERVER_URL || null,
      S3_ENDPOINT: Boolean(process.env.S3_ENDPOINT),
    },
    db: null,
    payload: null,
  }

  if (process.env.DATABASE_URI) {
    try {
      const u = new URL(process.env.DATABASE_URI)
      report.env.db_host = u.hostname
      report.env.db_port = u.port
      report.env.db_user = u.username
    } catch (e: any) {
      report.env.db_parse_error = String(e?.message || e)
    }
  }

  try {
    const { Client } = await import('pg')
    const client = new Client({ connectionString: process.env.DATABASE_URI })
    await client.connect()
    const r = await client.query(
      "select table_name from information_schema.tables where table_schema = 'public' order by table_name",
    )
    report.db = { ok: true, tables: r.rows.map((x: any) => x.table_name) }
    await client.end()
  } catch (e: any) {
    report.db = { ok: false, error: String(e?.message || e), code: e?.code || null }
  }

  try {
    const { getPayload } = await import('payload')
    const config = (await import('@payload-config')).default
    const payload = await getPayload({ config })
    const r = await payload.find({ collection: 'users', limit: 1 })
    report.payload = { ok: true, users: r.totalDocs }
  } catch (e: any) {
    report.payload = { ok: false, error: String(e?.message || e), code: e?.code || null }
  }

  return NextResponse.json(report)
}