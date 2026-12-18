import type { ReactNode } from "react";
import c from "../cabinet.module.css";

export function Crumbs({
  items = [],
}: {
  items?: { label: string; href?: string }[];
}) {
  return (
    <div className={c.crumb}>
      {items.length === 0 ? (
        "Кабинет"
      ) : (
        <>
          <a href="/workspace">Кабинет</a>
          {items.map((item, index) => (
            <span key={`${item.label}:${index}`}>
              {" / "}
              {item.href ? <a href={item.href}>{item.label}</a> : item.label}
            </span>
          ))}
        </>
      )}
    </div>
  );
}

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
  return (
    <header className={c.head}>
      <div>
        <small>{kicker ?? "Кабинет"}</small>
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
