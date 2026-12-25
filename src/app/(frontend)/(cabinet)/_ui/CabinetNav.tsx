"use client";
import { usePathname } from "next/navigation";
import {
  NAV_GROUPS,
  NAV_SECTIONS,
  navSection,
  roleRank,
  type CountKey,
  type NavGroup,
} from "@/lib/cabinetNav";
import { CABINET, TITLES } from "@/lib/cabinet";
import c from "../cabinet.module.css";

/**
 * Боковая панель кабинета. Пункты, группы, подписи и порядок берутся из
 * справочника `src/lib/cabinetNav.ts` — того же, что питает путь «где я»
 * и подпись раздела в шапке страницы.
 */
export function CabinetNav({
  role,
  counts,
}: {
  role: string;
  counts: Record<CountKey, number | null>;
}) {
  const path = usePathname();
  const rank = roleRank(role);
  const active = navSection(path)?.key ?? null;

  const visible = NAV_SECTIONS.filter(
    (section) => section.inNav !== false && rank >= section.rank,
  );

  const group = (key: NavGroup, label: string) => {
    const items = visible.filter((section) => section.group === key);
    return items.length ? (
      <div className={c.group} key={key}>
        <small>{label}</small>
        {items.map((section) => {
          const count = section.count ? counts[section.count] : null;
          return (
            <a
              key={section.key}
              href={section.href}
              className={c.item}
              aria-current={active === section.key ? "page" : undefined}
            >
              <span>{TITLES[section.key]}</span>
              {typeof count === "number" && count > 0 && <b>{count}</b>}
            </a>
          );
        })}
      </div>
    ) : null;
  };

  return (
    <aside className={c.nav}>
      {rank >= roleRank("gm") && (
        <a className={c.createBtn} href={CABINET.create}>
          ＋ Создать
        </a>
      )}
      <nav aria-label="Разделы кабинета">
        {NAV_GROUPS.map((group_) => group(group_.key, group_.label))}
      </nav>
    </aside>
  );
}
