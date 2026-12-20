"use client";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { entityType, entityTypes, visibilityLabels } from "@/lib/entities";
import { uploadPicture, write, type Picture, type Values } from "./actions";
import { DeleteButton } from "./DeleteButton";
import { path } from "./model";
import s from "./desk.module.css";

const MAX_LINKS = 12;

type Initial = {
  id: number;
  stamp: string;
  name: string;
  type: string;
  visibility: string;
  summary: string;
  text: string | null;
  gameDate: string;
  scope: string;
  affectedWorlds: number[];
  tags: string;
  related: { entity: number; label: string }[];
  code: string;
  picture: Picture | null;
};

export function Editor({
  world,
  auto,
  owner,
  canCode,
  canMultiverse,
  worlds,
  choices,
  initial,
}: {
  world: number;
  /** Можно ли завести мультивселенское событие (Администратор и Хранитель). */
  canMultiverse: boolean;
  /** Опубликованные миры для выбора затронутых (без домашнего мира записи). */
  worlds: { id: number; name: string }[];
  auto: boolean;
  owner: boolean;
  /** Код записи ведёт Куратор и выше — Мастеру поле не показываем. */
  canCode: boolean;
  /** Канон этого мира, доступный автору: из него выбирают связанные записи. */
  choices: { id: number; name: string; type: string }[];
  initial?: Initial;
}) {
  const router = useRouter();
  const picker = useRef<HTMLInputElement>(null);
  const [values, setValues] = useState<Values>({
    name: initial?.name ?? "",
    type: initial?.type ?? "event",
    visibility: initial?.visibility ?? "gm",
    summary: initial?.summary ?? "",
    text: initial?.text ?? "",
    gameDate: initial?.gameDate ?? "",
    scope: initial?.scope ?? "world",
    affectedWorlds: initial?.affectedWorlds ?? [],
    tags: initial?.tags ?? "",
    related: initial?.related ?? [],
    code: initial?.code ?? "",
    image: initial?.picture?.id ?? null,
    alt: initial?.picture?.alt ?? "",
  });
  const [preview, setPreview] = useState<Picture | null>(
    initial?.picture ?? null,
  );
  // Отличаем «картинку не трогали» от «автор её убрал»: иначе сохранение
  // черновика затирало бы изображение пустым значением.
  const [touched, setTouched] = useState(false);
  const [meta, setMeta] = useState({
    id: initial?.id ?? 0,
    stamp: initial?.stamp ?? "",
  });
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [pending, startTransition] = useTransition();
  const locked = busy || pending || uploading;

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

  function addLink() {
    if (locked || values.related.length >= MAX_LINKS) return;
    setValues({
      ...values,
      related: [...values.related, { entity: 0, label: "" }],
    });
    setDone("");
  }

  function setLink(index: number, patch: Partial<{ entity: number; label: string }>) {
    const next = values.related.map((row, i) =>
      i === index ? { ...row, ...patch } : row,
    );
    // Одну и ту же запись вторая строка не выбирает — остаётся одна.
    const keep =
      patch.entity && patch.entity > 0
        ? next.filter((row, i) => i === index || row.entity !== patch.entity)
        : next;
    setValues({ ...values, related: keep });
    setDone("");
  }

  function dropLink(index: number) {
    setValues({
      ...values,
      related: values.related.filter((_, i) => i !== index),
    });
    setDone("");
  }

  async function pick(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || locked) return;
    setUploading(true);
    setError("");
    setDone("");
    const body = new FormData();
    body.set("file", file);
    body.set("world", String(world));
    body.set("visibility", values.visibility);
    body.set("alt", values.alt || values.name);
    const result = await uploadPicture(body);
    setUploading(false);
    if (!result.picture) {
      setError(result.error ?? "Не удалось загрузить изображение.");
      return;
    }
    setPreview(result.picture);
    setTouched(true);
    setValues((old) => ({
      ...old,
      image: result.picture!.id,
      alt: result.picture!.alt || old.alt,
    }));
  }

  function drop() {
    if (locked) return;
    setPreview(null);
    setTouched(true);
    setValues((old) => ({ ...old, image: null, alt: "" }));
    setDone("");
  }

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
      values: touched ? values : { ...values, image: undefined },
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
      <div className={s.pair}>
        <label>
          Дата игры
          <input
            type="date"
            name="gameDate"
            max="2100-12-31"
            value={values.gameDate}
            onChange={field("gameDate")}
          />
        </label>
        {canCode && (
          <label>
            Код записи
            <input
              name="code"
              maxLength={40}
              value={values.code ?? ""}
              onChange={field("code")}
              placeholder="Например SP-014"
            />
          </label>
        )}
      </div>
      <label>
        Метки
        <input
          name="tags"
          maxLength={520}
          value={values.tags}
          onChange={field("tags")}
          placeholder="через запятую: хроники, север, артефакты"
        />
      </label>
      <label>
        Масштаб события
        <select name="scope" value={values.scope} onChange={field("scope")}>
          <option value="world">Внутримировое — решает Куратор мира</option>
          <option value="crossworld">
            Межмировое — согласуют Кураторы затронутых миров
          </option>
          {canMultiverse && (
            <option value="multiverse">
              Мультивселенское — утверждает только Хранитель
            </option>
          )}
        </select>
        <small className={s.hint}>
          {values.scope === "world"
            ? "Последствия остаются в этом мире: заявку решает его Куратор."
            : values.scope === "crossworld"
              ? "Куратор этого мира одобряет заявку, затронутые миры согласуют, утверждает Администратор или Хранитель."
              : "Куратор этого мира одобряет заявку, в канон её переводит только Хранитель."}
        </small>
      </label>
      {values.scope === "crossworld" && (
        <fieldset className={s.links}>
          <legend className={s.legend}>Затронутые миры</legend>
          {!worlds.filter((item) => item.id !== world).length && (
            <p className={s.hint}>
              Других опубликованных миров пока нет — межмировое событие завести
              некуда.
            </p>
          )}
          {worlds
            .filter((item) => item.id !== world)
            .map((item) => (
              <label key={item.id} className={s.check}>
                <input
                  type="checkbox"
                  name="affectedWorlds"
                  value={item.id}
                  checked={values.affectedWorlds.includes(item.id)}
                  onChange={(event) => {
                    setValues({
                      ...values,
                      affectedWorlds: event.target.checked
                        ? [...values.affectedWorlds, item.id]
                        : values.affectedWorlds.filter((id) => id !== item.id),
                    });
                    setDone("");
                  }}
                />
                <span>{item.name}</span>
              </label>
            ))}
          <p className={s.hint}>
            Отметьте миры, чьи Кураторы должны согласовать изменения. Пока
            согласны не все, запись не уходит в канон.
          </p>
        </fieldset>
      )}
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

      <fieldset className={s.links}>
        <legend className={s.legend}>Связанные записи</legend>
        {!values.related.length && (
          <p className={s.hint}>
            Связанные записи — это другие записи этого мира, с которыми эта
            связана по смыслу: место службы, брат, соперник. Подпись связи
            показывается рядом с названием.
          </p>
        )}
        {values.related.map((row, index) => (
          <div className={s.linkRow} key={index}>
            <select
              aria-label="Связанная запись"
              value={row.entity}
              disabled={locked}
              onChange={(event) =>
                setLink(index, { entity: Number(event.target.value) })
              }
            >
              <option value={0}>— выберите запись —</option>
              {choices.map((choice) => (
                <option key={choice.id} value={choice.id}>
                  {entityType(choice.type)?.glyph ?? "·"} {choice.name}
                </option>
              ))}
            </select>
            <input
              aria-label="Подпись связи"
              maxLength={60}
              value={row.label}
              disabled={locked}
              onChange={(event) =>
                setLink(index, { label: event.target.value })
              }
              placeholder="Место службы, брат, соперник…"
            />
            <button
              type="button"
              className={s.secondary}
              disabled={locked}
              onClick={() => dropLink(index)}
            >
              Убрать
            </button>
          </div>
        ))}
        {values.related.length < MAX_LINKS && (
          <button
            type="button"
            className={s.secondary}
            disabled={locked || !choices.length}
            onClick={addLink}
          >
            Добавить связь
          </button>
        )}
        {!choices.length && (
          <p className={s.hint}>
            В этом мире пока нет других канонических записей, доступных вам для
            связи.
          </p>
        )}
      </fieldset>

      <div className={s.picture}>
        <span className={s.legend}>Изображение</span>
        {preview ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={preview.url} alt={values.alt} className={s.thumb} />
            <label>
              Подпись к изображению
              <input
                name="alt"
                maxLength={300}
                value={values.alt}
                onChange={(event) => {
                  // Правка одной подписи тоже должна сохраняться.
                  setTouched(true);
                  field("alt")(event);
                }}
                placeholder="Что изображено"
              />
            </label>
            <div className={s.pictureBar}>
              <button
                type="button"
                className={s.secondary}
                disabled={locked}
                onClick={() => picker.current?.click()}
              >
                Заменить
              </button>
              <button
                type="button"
                className={s.secondary}
                disabled={locked}
                onClick={drop}
              >
                Удалить
              </button>
            </div>
          </>
        ) : (
          <>
            <button
              type="button"
              className={s.dropzone}
              disabled={locked}
              onClick={() => picker.current?.click()}
            >
              {uploading
                ? "Загрузка…"
                : "Выбрать файл · JPEG, PNG, WebP, AVIF, GIF · до 8 МБ"}
            </button>
            <p className={s.hint}>
              Файл получит видимость записи. До канонизации его видят только вы,
              Куратор мира и Хранитель.
            </p>
          </>
        )}
        <input
          ref={picker}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/avif,image/gif"
          tabIndex={-1}
          aria-hidden="true"
          className={s.picker}
          onChange={pick}
        />
      </div>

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
      {initial?.id ? <DeleteButton id={initial.id} where="form" /> : null}
    </form>
  );
}
