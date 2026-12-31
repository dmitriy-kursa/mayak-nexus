"use client";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { navGroupLabel, navTrail } from "@/lib/cabinetNav";
import c from "../cabinet.module.css";

/**
 * Путь «где я». Строится из справочника разделов по адресу; страница передаёт
 * только то, что не выводится из адреса (название мира, «Команда мира»).
 */
export function Crumbs({
  trail = [],
}: {
  trail?: { label: string; href?: string }[];
}) {
  const path = usePathname();
  const crumbs = [...navTrail(path), ...trail];
  return (
    <div className={c.crumb}>
      <a href="/workspace">Кабинет</a>
      {crumbs.map((item, index) => (
        <span key={`${item.label}:${index}`}>
          {" / "}
          {index === crumbs.length - 1 || !item.href ? (
            item.label
          ) : (
            <a href={item.href}>{item.label}</a>
          )}
        </span>
      ))}
    </div>
  );
}

/**
 * Шапка страницы. Подпись раздела берётся из справочника навигации по адресу;
 * `kicker` оставлен только для страниц вне структуры кабинета.
 */
export function PageHead({
  title,
  lead,
  kicker,
  actions,
}: {
  title: string;
  lead?: ReactNode;
  kicker?: string;
  actions?: ReactNode;
}) {
  const path = usePathname();
  return (
    <header className={c.head}>
      <div>
        <small>{kicker ?? navGroupLabel(path) ?? "Кабинет"}</small>
        <h1>{title}</h1>
        {lead && <p>{lead}</p>}
      </div>
      {actions && <div className={c.headActions}>{actions}</div>}
    </header>
  );
}

export function Tabs({
  label,
  items,
}: {
  label: string;
  items: { href: string; label: string; current?: boolean }[];
}) {
  return (
    <nav className={c.tabs} aria-label={label}>
      {items.map((item) => (
        <a
          key={item.href + item.label}
          href={item.href}
          aria-current={item.current ? "page" : undefined}
        >
          {item.label}
        </a>
      ))}
    </nav>
  );
}

export function Chips({
  label,
  items,
}: {
  label: string;
  items: { href: string; label: string; count?: number; current?: boolean }[];
}) {
  return (
    <nav className={c.chips} aria-label={label}>
      {items.map((item) => (
        <a
          key={item.href + item.label}
          href={item.href}
          aria-current={item.current ? "page" : undefined}
        >
          {item.label}
          {typeof item.count === "number" && <b>{item.count}</b>}
        </a>
      ))}
    </nav>
  );
}

/** Общая поверхность смыслового блока. Заголовок карточки — h2 размером --fs-h3. */
export function Card({
  title,
  kicker,
  lead,
  actions,
  id,
  className,
  children,
}: {
  title?: ReactNode;
  kicker?: string;
  lead?: ReactNode;
  actions?: ReactNode;
  id?: string;
  className?: string;
  children?: ReactNode;
}) {
  const head = kicker || title || lead || actions;
  return (
    <section
      id={id}
      className={[c.card, className].filter(Boolean).join(" ")}
    >
      {head && (
        <header className={c.cardHead}>
          <div className={c.cardMain}>
            {kicker && <small className={c.kicker}>{kicker}</small>}
            {title && <h2 className={c.cardTitle}>{title}</h2>}
            {lead && <p className={c.cardLead}>{lead}</p>}
          </div>
          {actions && <div className={c.headActions}>{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

export function Stack({
  className,
  children,
}: {
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div className={[c.stack, className].filter(Boolean).join(" ")}>
      {children}
    </div>
  );
}

/** Список строк: заголовок, мета и действие в одной строке. */
export function List({
  label,
  children,
}: {
  label?: string;
  children?: ReactNode;
}) {
  return (
    <ul className={c.list} aria-label={label}>
      {children}
    </ul>
  );
}

export function Row({
  title,
  meta,
  actions,
  children,
}: {
  title: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <li className={c.rowItem}>
      <div className={c.rowMain}>
        <p className={c.rowTitle}>{title}</p>
        {meta && <p className={c.rowMeta}>{meta}</p>}
        {children}
      </div>
      {actions && <div className={c.rowActions}>{actions}</div>}
    </li>
  );
}

/** Пустое состояние: что произошло, что можно сделать. */
export function EmptyState({
  title,
  hint,
  action,
}: {
  title: string;
  hint?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className={c.empty}>
      <p className={c.emptyTitle}>{title}</p>
      {hint && <p className={c.emptyHint}>{hint}</p>}
      {action && <div className={c.emptyAction}>{action}</div>}
    </div>
  );
}

/** Раскрывающийся онлайн-блок: свёрнут по умолчанию, работает без JS и с клавиатуры.
 * Заголовок — h2-размером --fs-h3; подпись — kicker, как у Card. */
export function Fold({
  kicker,
  title,
  id,
  className,
  children,
}: {
  kicker?: string;
  title: ReactNode;
  id?: string;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <details
      className={[c.fold, className].filter(Boolean).join(" ")}
      id={id}
    >
      <summary className={c.foldSummary}>
        <span className={c.foldHead}>
          {kicker && <small>{kicker}</small>}
          <span className={c.foldTitle}>{title}</span>
        </span>
      </summary>
      <div className={c.foldBody}>{children}</div>
    </details>
  );
}

/** Метка состояния. Значение всегда передаётся словом. */
export function Badge({
  tone = "muted",
  children,
}: {
  tone?: "muted" | "accent" | "ok" | "danger";
  children: ReactNode;
}) {
  return (
    <span className={c.badge} data-tone={tone}>
      {children}
    </span>
  );
}
