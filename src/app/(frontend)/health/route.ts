import { NextResponse } from 'next/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  const report: any = {
    env: {
      DATABASE_URI: Boolean(process.env.DATABASE_URI),
      PAYLOAD_SECRET: Boolean(process.env.PAYLOAD_SECRET),
      NEXT_PUBLIC_SERVER_URL: process.env.NEXT_PUBLIC_SERVER_URL || null,
      S3_ENDPOINT: process.env.S3_ENDPOINT || null,
      S3_REGION: process.env.S3_REGION || null,
      S3_BUCKET: process.env.S3_BUCKET || null,
      S3_ACCESS_KEY_ID: Boolean(process.env.S3_ACCESS_KEY_ID),
      S3_SECRET_ACCESS_KEY: Boolean(process.env.S3_SECRET_ACCESS_KEY),
    },
    db: null,
    payload: null,
    s3: null,
    s3write: null,
  }

  try {
    const { Client } = await import('pg')
    const client = new Client({ connectionString: process.env.DATABASE_URI })
    await client.connect()
    const r = await client.query(
      "select table_name from information_schema.tables where table_schema = 'public' order by table_name",
    )
    report.db = { ok: true, count: r.rows.length }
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

  let s3Client: any = null

  try {
    const { S3Client, HeadBucketCommand } = await import('@aws-sdk/client-s3')
    s3Client = new S3Client({
      region: process.env.S3_REGION,
      endpoint: process.env.S3_ENDPOINT || undefined,
      forcePathStyle: Boolean(process.env.S3_ENDPOINT),
      credentials: {
        accessKeyId: process.env.S3_ACCESS_KEY_ID || '',
        secretAccessKey: process.env.S3_SECRET_ACCESS_KEY || '',
      },
    })
    await s3Client.send(new HeadBucketCommand({ Bucket: process.env.S3_BUCKET }))
    report.s3 = { ok: true, bucket: process.env.S3_BUCKET }
  } catch (e: any) {
    report.s3 = {
      ok: false,
      error: String(e?.message || e),
      name: e?.name || null,
      code: e?.$metadata?.httpStatusCode || null,
    }
  }

  if (s3Client) {
    try {
      const { PutObjectCommand, DeleteObjectCommand } = await import('@aws-sdk/client-s3')
      const key = `health/ping-${Date.now()}.txt`

      await s3Client.send(
        new PutObjectCommand({
          Bucket: process.env.S3_BUCKET,
          Key: key,
          Body: Buffer.from('ping'),
          ContentType: 'text/plain',
        }),
      )
      await s3Client.send(
        new DeleteObjectCommand({ Bucket: process.env.S3_BUCKET, Key: key }),
      )
      report.s3write = { ok: true, key }
    } catch (e: any) {
      report.s3write = {
        ok: false,
        error: String(e?.message || e),
        name: e?.name || null,
        code: e?.$metadata?.httpStatusCode || null,
      }
    }
  }

  return NextResponse.json(report)
}