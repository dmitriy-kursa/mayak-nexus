"use server";

import { APIError } from "payload";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { session } from "../../../session";

type FragmentRow = { entity?: number; key: string };

const keyPattern = /^[a-z0-9_-]{1,48}$/;

function parseFragment(value: string): FragmentRow | null {
  if (value.startsWith("w:")) {
    const key = value.slice(2);
    return keyPattern.test(key) ? { key } : null;
  }
  if (value.startsWith("e:")) {
    const [, raw, key] = value.split(":");
    const entity = Number(raw);
    return Number.isSafeInteger(entity) && entity > 0 && keyPattern.test(key ?? "")
      ? { entity, key }
      : null;
  }
  return null;
}

function target(world: number, extra: { done?: string; error?: string }) {
  const params = new URLSearchParams();
  if (Number.isSafeInteger(world) && world > 0) params.set("world", String(world));
  if (extra.done) params.set("done", extra.done);
  if (extra.error) params.set("error", extra.error);
  return "/workspace/openings?" + params.toString();
}

function errorCode(error: unknown, fallback: string) {
  const status = (error as APIError | undefined)?.status;
  if (status === 401 || status === 403) return "rights";
  if (status === 404) return "denied";
  return fallback;
}

export async function createOpening(formData: FormData) {
  const { payload, user } = await session();
  if (!user) redirect("/login?next=/workspace/openings");
  const world = Number(formData.get("world"));
  const name = String(formData.get("name") ?? "").trim();
  const note = String(formData.get("note") ?? "").trim();
  const entities = [
    ...new Set(
      formData
        .getAll("entities")
        .map((value) => Number(value))
        .filter((id) => Number.isSafeInteger(id) && id > 0),
    ),
  ];
  const fragments = formData
    .getAll("fragments")
    .map((value) => parseFragment(String(value)))
    .filter((row): row is FragmentRow => row !== null);
  if (
    !Number.isSafeInteger(world) ||
    world < 1 ||
    !name ||
    name.length > 200 ||
    note.length > 2000
  )
    redirect(target(world, { error: "invalid" }));

  let error = "";
  try {
    await payload.create({
      collection: "openings",
      user,
      overrideAccess: false,
      data: {
        name,
        note: note || null,
        world,
        entities,
        fragments,
      } as any,
    });
  } catch (e) {
    error = errorCode(e, "materials");
  }
  if (error) redirect(target(world, { error }));
  revalidatePath("/workspace/openings");
  revalidatePath("/workspace/openings/received");
  redirect(target(world, { done: "created" }));
}

export async function grantOpening(formData: FormData) {
  const { payload, user } = await session();
  if (!user) redirect("/login?next=/workspace/openings");
  const world = Number(formData.get("world"));
  const opening = Number(formData.get("opening"));
  const recipient = Number(formData.get("user"));
  if (!opening || !recipient) redirect(target(world, { error: "invalid" }));

  let error = "";
  try {
    await payload.create({
      collection: "grants",
      user,
      overrideAccess: false,
      data: { opening, user: recipient } as any,
    });
  } catch (e) {
    const message = String((e as Error | undefined)?.message ?? "");
    error = message.includes("уже выдано") ? "duplicate" : errorCode(e, "denied");
  }
  if (error) redirect(target(world, { error }));
  revalidatePath("/workspace/openings");
  revalidatePath("/workspace/openings/received");
  redirect(target(world, { done: "granted" }));
}

export async function revokeGrant(formData: FormData) {
  const { payload, user } = await session();
  if (!user) redirect("/login?next=/workspace/openings");
  const world = Number(formData.get("world"));
  const grant = Number(formData.get("grant"));
  if (!grant) redirect(target(world, { error: "invalid" }));

  let error = "";
  try {
    await payload.update({
      collection: "grants",
      id: grant,
      user,
      overrideAccess: false,
      data: { revoked: true } as any,
    });
  } catch (e) {
    error = errorCode(e, "denied");
  }
  if (error) redirect(target(world, { error }));
  revalidatePath("/workspace/openings");
  revalidatePath("/workspace/openings/received");
  redirect(target(world, { done: "revoked" }));
}

export async function deleteOpening(formData: FormData) {
  const { payload, user } = await session();
  if (!user) redirect("/login?next=/workspace/openings");
  const world = Number(formData.get("world"));
  const opening = Number(formData.get("opening"));
  if (!opening) redirect(target(world, { error: "invalid" }));

  let error = "";
  try {
    await payload.delete({
      collection: "openings",
      id: opening,
      user,
      overrideAccess: false,
    });
  } catch (e) {
    error = errorCode(e, "denied");
  }
  if (error) redirect(target(world, { error }));
  revalidatePath("/workspace/openings");
  revalidatePath("/workspace/openings/received");
  redirect(target(world, { done: "deleted" }));
}
