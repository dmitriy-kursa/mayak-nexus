import { cache } from "react";
import { headers } from "next/headers";
import config from "@payload-config";
import { getPayload } from "payload";
export const session = cache(async () => {
  const payload = await getPayload({ config });
  const { user } = await payload.auth({ headers: await headers() });
  return { user, payload };
});
