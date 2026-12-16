import path from "node:path";

// Каталог локального хранилища. Лежит вне public/, поэтому Next.js его не раздаёт.
export const MEDIA_DIR = path.resolve(process.cwd(), "media");

export const s3Ready = () =>
  Boolean(
    process.env.S3_BUCKET &&
      process.env.S3_REGION &&
      process.env.S3_ACCESS_KEY_ID &&
      process.env.S3_SECRET_ACCESS_KEY,
  );
