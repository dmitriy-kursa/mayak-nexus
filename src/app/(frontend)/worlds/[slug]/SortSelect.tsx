"use client";
import type { ChangeEvent } from "react";

/**
 * v0.6.16 — выбор сортировки энциклопедии. Работает внутри обычной GET-формы:
 * без JavaScript применяется кнопкой «Найти», с ним — сразу при выборе.
 */
export function SortSelect({
  value,
  options,
}: {
  value: string;
  options: ReadonlyArray<{ value: string; label: string }>;
}) {
  return (
    <select
      name="sort"
      defaultValue={value}
      aria-label="Сортировка записей"
      onChange={(event: ChangeEvent<HTMLSelectElement>) => {
        event.currentTarget.form?.requestSubmit();
      }}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}
