import config from "@payload-config";
import { headers } from "next/headers";
import { getPayload } from "payload";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { MEDIA_DIR, s3Ready } from "@/lib/mediaDir";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Одинаковый ответ для отсутствующего и для запрещённого файла:
// по нему нельзя определить, существует ли запись.
const notFound = () =>
  new Response("Не найдено", {
    status: 404,
    headers: {
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
      "X-Content-Type-Options": "nosniff",
    },
  });

async function fromBucket(key: string) {
  const env = process.env;
  const { S3Client, GetObjectCommand } = await import("@aws-sdk/client-s3");
  const client = new S3Client({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    forcePathStyle: Boolean(env.S3_ENDPOINT),
    requestChecksumCalculation: "WHEN_REQUIRED",
    credentials: {
      accessKeyId: env.S3_ACCESS_KEY_ID as string,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY as string,
    },
  });
  const object = await client.send(
    new GetObjectCommand({ Bucket: env.S3_BUCKET as string, Key: key }),
  );
  if (!object.Body) return null;
  return Uint8Array.from(await object.Body.transformToByteArray());
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const fileId = Number(id);
  if (!Number.isSafeInteger(fileId) || fileId < 1) return notFound();

  const payload = await getPayload({ config });
  const { user } = await payload.auth({ headers: await headers() });

  // Права проверяет сам Payload по правилам коллекции «Медиафайлы».
  const doc = await payload
    .findByID({
      collection: "media",
      id: fileId,
      depth: 0,
      user,
      overrideAccess: false,
      disableErrors: true,
    })
    .catch(() => null);
  if (!doc?.filename || !doc.mimeType) return notFound();

  let body: Uint8Array | null = null;
  try {
    body = s3Ready()
      ? await fromBucket(doc.filename)
      : await readFile(path.join(MEDIA_DIR, path.basename(doc.filename)));
  } catch {
    body = null;
  }
  if (!body) return notFound();

  const stamp = String(doc.updatedAt ?? "");
  const etag = `"${fileId}-${Buffer.from(stamp).toString("base64url").slice(0, 20)}"`;
  const open = doc.visibility === "public";
  const common: Record<string, string> = {
    ETag: etag,
    "Cache-Control": open
      ? "public, max-age=3600, stale-while-revalidate=86400"
      : "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex, nofollow",
    "Cross-Origin-Resource-Policy": "same-origin",
  };

  if (request.headers.get("if-none-match") === etag)
    return new Response(null, { status: 304, headers: common });

  const name = doc.filename.replace(/["\\\r\n]/g, "");
  const download = new URL(request.url).searchParams.has("download");

  return new Response(body as unknown as BodyInit, {
    status: 200,
    headers: {
      ...common,
      "Content-Type": doc.mimeType,
      "Content-Length": String(body.byteLength),
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${name}"`,
      // Защита от исполнения содержимого, если файл когда-нибудь окажется активным.
      "Content-Security-Policy":
        "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
    },
  });
}
