import { existsSync } from "node:fs";
import {session} from './session'
import { Archive } from "./Archive";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const {user,payload}=await session()
  const { docs } = await payload.find({
    collection: "worlds",
    user,
    overrideAccess: false,
    draft: false,
    where: { _status: { equals: "published" } },
    depth: 1,
    pagination: false,
    sort: "name",
    select: {
      updatedAt: true,
      name: true,
      slug: true,
      summary: true,
      cover: true,
      genre: true,
      system: true,
      worldStatus: true,
      featured: true,
    },
  });
  const worlds = docs
    .map((w) => ({
      date: w.updatedAt,
      id: String(w.id),
      slug: w.slug,
      name: w.name || "Без названия",
      summary: w.summary || "",
      cover: typeof w.cover === "object" ? w.cover?.url || "" : "",
      genre: w.genre || "",
      system: w.system || "",
      active: w.worldStatus === "active",
      featured: Boolean(w.featured),
    }))
    .sort((a, b) => Number(b.featured) - Number(a.featured));
  const hero = existsSync("public/images/backgrounds/hero.webp")
    ? "/images/backgrounds/hero.webp"
    : "/mayak-ui/sky.webp";
  return (
    <Archive
      hero={hero}
      worlds={worlds}
      viewer={user ? { name: user.displayName, role: user.role } : null}
    />
  );
}
