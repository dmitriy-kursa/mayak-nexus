"use client";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import s from "./carousel.module.css";

/**
 * v0.6.16 — горизонтальная карусель главной страницы («Новые записи», «Последние изменения»).
 * На широком экране видно 4 карточки из 8, остальные прокручиваются стрелками, свайпом или
 * колесом мыши по горизонтали. Сервер отдаёт готовые карточки, карусель только листает.
 */
export function Carousel({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  const track = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ start: true, end: false });

  const update = useCallback(() => {
    const el = track.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    setEdge({
      start: el.scrollLeft <= 2,
      end: max <= 2 || el.scrollLeft >= max - 2,
    });
  }, []);

  useEffect(() => {
    update();
    const el = track.current;
    if (!el) return;
    el.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    const observer =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    observer?.observe(el);
    return () => {
      el.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      observer?.disconnect();
    };
  }, [update]);

  const step = (direction: 1 | -1) => {
    const el = track.current;
    if (!el) return;
    const slide = el.querySelector<HTMLElement>("[data-slide]");
    const gap = 20;
    const width = slide
      ? slide.getBoundingClientRect().width + gap
      : el.clientWidth / 4;
    el.scrollBy({ left: direction * width, behavior: "smooth" });
  };

  return (
    <div className={s.wrap}>
      <div className={s.track} ref={track} role="list" aria-label={label}>
        {children}
      </div>
      <div className={s.nav}>
        <button
          type="button"
          onClick={() => step(-1)}
          disabled={edge.start}
          aria-label="Предыдущие"
        >
          ←
        </button>
        <button
          type="button"
          onClick={() => step(1)}
          disabled={edge.end}
          aria-label="Следующие"
        >
          →
        </button>
      </div>
    </div>
  );
}
