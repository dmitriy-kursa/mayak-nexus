import { atLeast } from "@/access";
import type { World, User } from "@/payload-types";
export const includesUser = (list: World["masters"], id: number) =>
  !!list?.some((x) => (typeof x === "number" ? x : x?.id) === id);
export function duty(user: User, w: Pick<World, "curators" | "masters">) {
  if (user.role === "lorekeeper") return "Хранитель";
  if (user.role === "admin") return "Администратор";
  if (user.role === "curator" && includesUser(w.curators, user.id))
    return "Куратор";
  if (atLeast(user, "gm") && includesUser(w.masters, user.id)) return "Мастер";
  return null;
}
