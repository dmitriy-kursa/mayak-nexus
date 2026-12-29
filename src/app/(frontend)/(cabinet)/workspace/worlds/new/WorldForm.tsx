"use client";

import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { CABINET } from "@/lib/cabinet";
import { richJson, richPlain } from "@/lib/richDoc";
import { slugify } from "@/lib/slug";
import { RichEditor } from "../../materials/RichEditor";
import { createWorld, uploadCover, type WorldCover } from "./actions";
import s from "../../materials/desk.module.css";

export type WorldUser = { id: number; name: string; role: string };

const ROLE_LABELS: Record<string, string> = {
  initiate: "Посвящённый",
  gm: "Мастер",
  curator: "Куратор",
  admin: "Администратор",
  lorekeeper: "Хранитель",
};

const WORLD_STATUS = [
  { value: "development", label: "В разработке" },
  { value: "active", label: "Активен" },
];

/** Текст из редактора: пустой — пустая строка, иначе канонический JSON Lexical. */
function canonRich(value: string): string {
  const json = richJson(value);
  return richPlain(json).trim() ? json : "";
}

export function WorldForm({
  users,
  keeper,
}: {
  users: WorldUser[];
  /** Хранитель: видит и заполняет «Тайну». */
  keeper: boolean;
}) {
  const router = useRouter();
  const picker = useRef<HTMLInputElement>(null);

  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [genre, setGenre] = useState("");
  const [system, setSystem] = useState("Любая");
  const [worldStatus, setWorldStatus] = useState("development");
  const [summary, setSummary] = useState("");
  const [description, setDescription] = useState("");
  const [featured, setFeatured] = useState(false);
  const [cover, setCover] = useState<WorldCover | null>(null);
  const [uploading, setUploading] = useState(false);
  const [masters, setMasters] = useState<number[]>([]);
  const [curators, setCurators] = useState<number[]>([]);
  const [closedAccess, setClosedAccess] = useState<number[]>([]);
  const [gmNotes, setGmNotes] = useState("");
  const [curatorNotes, setCuratorNotes] = useState("");
  const [ownerNotes, setOwnerNotes] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  const shownSlug = slugTouched ? slug : slugify(name);
  const masterUsers = useMemo(
    () => users.filter((u) => u.role === "gm" || u.role === "curator"),
    [users],
  );
  const curatorUsers = useMemo(
    () => users.filter((u) => u.role === "curator"),
    [users],
  );

  function toggle(list: number[], set: (next: number[]) => void, id: number) {
    set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  }

  async function pickCover(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || uploading) return;
    setError("");
    setUploading(true);
    try {
      const form = new FormData();
      form.set("file", file);
      form.set("alt", `Обложка мира ${name || ""}`.trim());
      const result = await uploadCover(form);
      if (!result.picture) {
        setError(result.error ?? "Не удалось загрузить обложку.");
        return;
      }
      setCover(result.picture);
    } catch {
      setError("Не удалось загрузить обложку — попробуйте ещё раз.");
    } finally {
      setUploading(false);
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (sending) return;
    setError("");
    setSending(true);
    try {
      const result = await createWorld({
        name,
        slug: slugTouched ? slug : slugify(name),
        genre,
        system,
        worldStatus,
        summary,
        description,
        featured,
        cover: cover ? cover.id : null,
        masters,
        curators,
        closedAccess,
        gmNotes,
        curatorNotes,
        ownerNotes,
      });
      if (result.error) {
        setError(result.error);
        return;
      }
      router.push(CABINET.worlds);
      router.refresh();
    } catch {
      setError("Не удалось создать мир — попробуйте ещё раз.");
    } finally {
      setSending(false);
    }
  }

  return (
    <form className={s.form} onSubmit={submit}>
      <label>
        Название мира
        <input
          name="name"
          required
          maxLength={160}
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Например, Стеклянный Архипелаг"
        />
      </label>
      <label>
        Адрес (латиницей)
        <input
          name="slug"
          required
          maxLength={80}
          value={shownSlug}
          onChange={(event) => {
            setSlugTouched(true);
            setSlug(event.target.value);
          }}
          placeholder="glass-archipelago"
        />
      </label>
      <div className={s.pair}>
        <label>
          Жанр
          <input
            name="genre"
            maxLength={80}
            value={genre}
            onChange={(event) => setGenre(event.target.value)}
            placeholder="Тёмное фэнтези, киберпанк…"
          />
        </label>
        <label>
          Система
          <input
            name="system"
            maxLength={80}
            value={system}
            onChange={(event) => setSystem(event.target.value)}
          />
        </label>
      </div>
      <div className={s.pair}>
        <label>
          Статус мира
          <select
            name="worldStatus"
            value={worldStatus}
            onChange={(event) => setWorldStatus(event.target.value)}
          >
            {WORLD_STATUS.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <label className={s.check}>
          <input
            type="checkbox"
            name="featured"
            checked={featured}
            onChange={(event) => setFeatured(event.target.checked)}
          />
          <span>На главной</span>
        </label>
      </div>
      <label>
        Краткое описание (для списков)
        <textarea
          name="summary"
          maxLength={1200}
          rows={3}
          value={summary}
          onChange={(event) => setSummary(event.target.value)}
        />
      </label>

      <div className={s.textField}>
        <span id="world-description" className={s.legend}>
          Описание мира
        </span>
        <RichEditor
          initialBody={description}
          onChange={(next) => setDescription(canonRich(next))}
          labelledBy="world-description"
        />
        <p className={s.hint}>
          Скрытый фрагмент: выделите текст в одном абзаце и нажмите «🔒 Скрытый фрагмент».
          Его увидит только тот, кому вы откроете доступ.
        </p>
      </div>

      <div className={s.picture}>
        <span className={s.legend}>Обложка</span>
        {cover ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={cover.url} alt={cover.alt} className={s.thumb} />
            <div className={s.pictureBar}>
              <button
                type="button"
                className={s.secondary}
                disabled={uploading}
                onClick={() => picker.current?.click()}
              >
                Заменить
              </button>
              <button
                type="button"
                className={s.secondary}
                disabled={uploading}
                onClick={() => setCover(null)}
              >
                Удалить
              </button>
            </div>
          </>
        ) : (
          <button
            type="button"
            className={s.dropzone}
            disabled={uploading}
            onClick={() => picker.current?.click()}
          >
            {uploading
              ? "Загрузка…"
              : "Выбрать файл · JPEG, PNG, WebP, AVIF, GIF · до 8 МБ"}
          </button>
        )}
        <input
          ref={picker}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/avif,image/gif"
          tabIndex={-1}
          aria-hidden="true"
          className={s.picker}
          onChange={pickCover}
        />
      </div>

      <fieldset className={s.links}>
        <legend className={s.legend}>Команда мира</legend>
        <label>
          Мастера мира
          <select
            multiple
            name="masters"
            value={masters.map(String)}
            onChange={(event) => {
              const picked = Array.from(event.target.selectedOptions).map((o) =>
                Number(o.value),
              );
              setMasters(picked);
            }}
          >
            {masterUsers.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name} · {ROLE_LABELS[u.role] ?? u.role}
              </option>
            ))}
          </select>
        </label>
        <label>
          Кураторы
          <select
            multiple
            name="curators"
            value={curators.map(String)}
            onChange={(event) => {
              const picked = Array.from(event.target.selectedOptions).map((o) =>
                Number(o.value),
              );
              setCurators(picked);
            }}
          >
            {curatorUsers.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Допуск к закрытому слою
          <select
            multiple
            name="closedAccess"
            value={closedAccess.map(String)}
            onChange={(event) => {
              const picked = Array.from(event.target.selectedOptions).map((o) =>
                Number(o.value),
              );
              setClosedAccess(picked);
            }}
          >
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name} · {ROLE_LABELS[u.role] ?? u.role}
              </option>
            ))}
          </select>
        </label>
        <p className={s.hint}>
          Удерживайте Ctrl (⌘) для выбора нескольких. Команду и допуск можно изменить и после
          создания — на странице команды мира.
        </p>
      </fieldset>

      <div className={s.textField}>
        <span id="world-gm-notes" className={s.legend}>
          Мастерская
        </span>
        <RichEditor
          initialBody={gmNotes}
          onChange={(next) => setGmNotes(canonRich(next))}
          labelledBy="world-gm-notes"
        />
        <p className={s.hint}>
          Видна команде мира, Администратору и Хранителю. Правка Куратора применяется сразу.
        </p>
      </div>
      <div className={s.textField}>
        <span id="world-secret-notes" className={s.legend}>
          Секретная
        </span>
        <RichEditor
          initialBody={curatorNotes}
          onChange={(next) => setCuratorNotes(canonRich(next))}
          labelledBy="world-secret-notes"
        />
        <p className={s.hint}>
          Видна только Куратору мира, Администратору и Хранителю. Правка Куратора применяется
          сразу.
        </p>
      </div>
      {keeper && (
        <div className={s.textField}>
          <span id="world-owner-notes" className={s.legend}>
            Тайна
          </span>
          <RichEditor
            initialBody={ownerNotes}
            onChange={(next) => setOwnerNotes(canonRich(next))}
            labelledBy="world-owner-notes"
          />
          <p className={s.hint}>Видна только Хранителю.</p>
        </div>
      )}

      {error && (
        <p role="alert" className={s.saveNote}>
          {error}
        </p>
      )}
      <div className={s.formActions}>
        <button type="submit" className={s.cta} disabled={sending}>
          {sending ? "Создаём…" : "Создать мир"}
        </button>
        <a href={CABINET.worlds}>Отмена</a>
      </div>
    </form>
  );
}
