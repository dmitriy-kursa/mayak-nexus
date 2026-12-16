"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { entityTypes, visibilityLabels } from "@/lib/entities";
import { write, type Values } from "./actions";
import { path } from "./model";
import s from "./desk.module.css";

type Initial = {
  id: number;
  stamp: string;
  name: string;
  type: string;
  visibility: string;
  summary: string;
  text: string | null;
};

export function Editor({
  world,
  auto,
  owner,
  initial,
}: {
  world: number;
  auto: boolean;
  owner: boolean;
  initial?: Initial;
}) {
  const router = useRouter();
  const [values, setValues] = useState<Values>({
    name: initial?.name ?? "",
    type: initial?.type ?? "event",
    visibility: initial?.visibility ?? "gm",
    summary: initial?.summary ?? "",
    text: initial?.text ?? "",
  });
  const [meta, setMeta] = useState({
    id: initial?.id ?? 0,
    stamp: initial?.stamp ?? "",
  });
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, startTransition] = useTransition();
  const locked = busy || pending;
  const field =
    (key: keyof Values) =>
    (
      event: React.ChangeEvent<
        HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
      >,
    ) => {
      setValues({ ...values, [key]: event.target.value });
      setDone("");
    };

  async function submit(send: boolean) {
    if (locked) return;
    setBusy(true);
    setError("");
    setDone("");
    const result = await write({
      id: meta.id,
      world,
      stamp: meta.stamp,
      send,
      values,
    });
    setBusy(false);
    if (result.error || !result.id || !result.stamp) {
      setError(result.error ?? "Не удалось сохранить. Попробуйте ещё раз.");
      return;
    }
    setMeta({ id: result.id, stamp: result.stamp });
    setDone(
      send
        ? auto
          ? "Запись опубликована в каноне."
          : "Заявка отправлена на рассмотрение."
        : initial?.text === null
          ? "Изменения сохранены."
          : "Черновик сохранён.",
    );
    startTransition(() => {
      router.replace(`${path}?id=${result.id}&saved=1`);
      router.refresh();
    });
  }

  return (
    <form
      className={s.form}
      onSubmit={(event) => {
        event.preventDefault();
        void submit(false);
      }}
    >
      <label>
        Название
        <input
          name="name"
          required
          maxLength={160}
          value={values.name}
          onChange={field("name")}
          placeholder="Например, Экспедиция за пределы Горизонта"
        />
      </label>
      <div className={s.pair}>
        <label>
          Тип записи
          <select name="type" value={values.type} onChange={field("type")}>
            {entityTypes.map((item) => (
              <option key={item.value} value={item.value}>
                {item.singular}
              </option>
            ))}
          </select>
        </label>
        <label>
          Видимость после канонизации
          <select
            name="visibility"
            value={values.visibility}
            onChange={field("visibility")}
          >
            {Object.entries(visibilityLabels)
              .filter(([key]) =>
                key === "owner" ? owner : key !== "secret" || !auto,
              )
              .map(([key, text]) => (
                <option key={key} value={key}>
                  {text}
                </option>
              ))}
          </select>
        </label>
      </div>
      <label>
        Краткое описание
        <textarea
          name="summary"
          rows={2}
          maxLength={1200}
          value={values.summary}
          onChange={field("summary")}
        />
      </label>
      {initial?.text === null ? (
        <p>
          Текст этой записи содержит сложное форматирование и сохранится без
          изменений. Для правки текста нужен полный редактор.
        </p>
      ) : (
        <label>
          Основной текст
          <textarea
            name="text"
            rows={10}
            maxLength={40000}
            value={values.text}
            onChange={field("text")}
            placeholder="Что произошло и что изменилось в мире?"
          />
        </label>
      )}
      <p>
        {auto
          ? "Публикация сразу добавит запись в канон."
          : "После отправки текст уходит Куратору. Правки — после возврата на доработку."}
      </p>
      {error && <p role="alert">{error}</p>}
      {done && <p role="status">{done}</p>}
      <div>
        <button
          type="button"
          disabled={locked}
          onClick={() => void submit(false)}
        >
          {busy ? "Сохранение…" : "Сохранить черновик"}
        </button>
        <button
          type="button"
          disabled={locked}
          onClick={() => void submit(true)}
        >
          {auto ? "Опубликовать в каноне" : "Отправить на рассмотрение"}
        </button>
      </div>
    </form>
  );
}
