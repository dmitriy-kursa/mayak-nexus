import { session } from "../../session";
export async function POST(req: Request) {
  if (
    req.headers.get("origin") !==
      (process.env.NEXT_PUBLIC_SERVER_URL || "http://localhost:3001") ||
    !req.headers.get("content-type")?.startsWith("application/json")
  )
    return new Response(null, { status: 403 });
  const { payload, user } = await session();
  if (!user) return new Response(null, { status: 401 });
  const body = await req.json().catch(() => null);
  const old = body?.current,
    password = body?.password;
  if (
    typeof old !== "string" ||
    !old ||
    typeof password !== "string" ||
    password.length < 10 ||
    password.length > 128 ||
    old === password
  )
    return new Response(null, { status: 400 });
  try {
    const auth = await payload.login({
      collection: "users",
      data: { email: user.email, password: old },
      depth: 0,
    });
    if (auth.user?.id !== user.id) throw Error();
  } catch {
    return new Response(null, { status: 403 });
  }
  await payload.update({
    collection: "users",
    id: user.id,
    user,
    overrideAccess: false,
    context: { verifiedNexusChange: true },
    data: { password },
    depth: 0,
  });
  return new Response(null, { status: 204 });
}
