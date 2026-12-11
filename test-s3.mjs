import { S3Client, HeadBucketCommand, PutObjectCommand } from '@aws-sdk/client-s3'

const client = new S3Client({
  region: process.env.S3_REGION,
  endpoint: process.env.S3_ENDPOINT,
  forcePathStyle: true,
  credentials: {
    accessKeyId: process.env.S3_ACCESS_KEY_ID,
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
  },
})

console.log('bucket:', process.env.S3_BUCKET)
console.log('region:', process.env.S3_REGION)

try {
  await client.send(new HeadBucketCommand({ Bucket: process.env.S3_BUCKET }))
  console.log('HeadBucket: OK')
} catch (e) {
  console.log('HeadBucket: ОШИБКА', e.name, e.message, e.$metadata?.httpStatusCode)
}

try {
  await client.send(
    new PutObjectCommand({
      Bucket: process.env.S3_BUCKET,
      Key: 'test/ping.txt',
      Body: Buffer.from('ping'),
      ContentType: 'text/plain',
    }),
  )
  console.log('PutObject: OK — файл записан')
} catch (e) {
  console.log('PutObject: ОШИБКА')
  console.log('  name :', e.name)
  console.log('  msg  :', e.message)
  console.log('  http :', e.$metadata?.httpStatusCode)
}