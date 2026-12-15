import { session } from "../../session";
import sharp from "sharp";
import {
  S3Client,
  GetObjectCommand,
  PutObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
export const runtime = "nodejs";
const max = 4_000_000;
async function handle(req: Request) {
  const { user } = await session();
  if (!user) return new Response(null, { status: 401 });
  const env = process.env;
  if (
    req.method !== "GET" &&
    req.headers.get("origin") !==
      (env.NEXT_PUBLIC_SERVER_URL || "http://localhost:3001")
  )
    return new Response(null, { status: 403 });
  if (
    env.AVATAR_BUCKET !== "avatars" ||
    !env.S3_ENDPOINT ||
    !env.S3_REGION ||
    !env.S3_ACCESS_KEY_ID ||
    !env.S3_SECRET_ACCESS_KEY
  )
    return new Response(null, { status: 503 });
  const client = new S3Client({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    forcePathStyle: true,
    requestChecksumCalculation: "WHEN_REQUIRED",
    credentials: {
      accessKeyId: env.S3_ACCESS_KEY_ID,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY,
    },
  });
  const key = { Bucket: "avatars", Key: `users/${user.id}.webp` };
  try {
    if (req.method === "GET") {
      const obj = await client.send(new GetObjectCommand(key));
      if (!obj.Body) return new Response(null, { status: 404 });
      return new Response(
        Uint8Array.from(await obj.Body.transformToByteArray()),
        {
          headers: {
            "Content-Type": "image/webp",
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
          },
        },
      );
    }
    if (req.method === "DELETE")
      await client.send(new DeleteObjectCommand(key));
    else {
      const size = Number(req.headers.get("content-length"));
      if (!(size > 0 && size <= max))
        return new Response(null, { status: 413 });
      let Body: Buffer;
      try {
        const raw = Buffer.from(await req.arrayBuffer());
        if (raw.length > max) return new Response(null, { status: 413 });
        const img = sharp(raw, { limitInputPixels: 25000000 });
        const meta = await img.metadata();
        if (
          !["jpeg", "png", "webp"].includes(meta.format ?? "") ||
          (meta.pages ?? 1) > 1
        )
          throw Error();
        Body = await img
          .rotate()
          .resize(512, 512, { fit: "cover" })
          .webp({ quality: 85 })
          .toBuffer();
      } catch {
        return new Response(null, { status: 415 });
      }
      await client.send(
        new PutObjectCommand({
          ...key,
          Body,
          ContentType: "image/webp",
          CacheControl: "private,no-store",
        }),
      );
    }
    return new Response(null, { status: 204 });
  } catch (e) {
    return new Response(null, {
      status: (e as Error).name === "NoSuchKey" ? 404 : 502,
    });
  } finally {
    client.destroy();
  }
}
export { handle as GET, handle as POST, handle as DELETE };
