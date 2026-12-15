"use client";
import { useEffect, useId, useRef, useState } from "react";
import { closedHelp } from "@/lib/closedFragments";
import styles from "./worlds.module.css";

export function Redaction() {
  const [opened, setOpened] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  const hint = useRef<HTMLSpanElement>(null);
  const id = useId();
  useEffect(() => {
    if (!opened) return;
    function reposition() {
      if (!hint.current || !box.current) return;
      const { left } = box.current.getBoundingClientRect();
      hint.current.style.left =
        Math.min(0, window.innerWidth - 18 - left - hint.current.offsetWidth) +
        "px";
    }
    function close(e: PointerEvent) {
      if (!box.current?.contains(e.target as Node)) setOpened(false);
    }
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") setOpened(false);
    }
    reposition();
    window.addEventListener("resize", reposition);
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("resize", reposition);
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", escape);
    };
  }, [opened]);
  return (
    <span
      ref={box}
      className={styles.redaction}
      data-open={opened}
      onMouseEnter={() => setOpened(true)}
      onMouseLeave={() => setOpened(false)}
    >
      <button
        type="button"
        aria-label="Закрытый фрагмент. Как получить доступ?"
        aria-describedby={id}
        aria-expanded={opened}
        className={styles.redacted}
        onClick={() => setOpened(true)}
        onFocus={() => setOpened(true)}
        onBlur={() => setOpened(false)}
      >
        <span aria-hidden="true">▰ ▰▰▰ ▰▰</span>
      </button>
      <span id={id} ref={hint} className={styles.redactionHint} role="tooltip">
        {closedHelp}
      </span>
    </span>
  );
}
