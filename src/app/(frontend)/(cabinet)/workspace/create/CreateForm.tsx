"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { entityTypes, visibilityLabels } from "@/lib/entities";
import { richJson, richPlain } from "@/lib/richDoc";
import { RichEditor } from "../materials/RichEditor";
import type { Picture, Values } from "../materials/actions";
import { sendPicture } from "../materials/pictureClient";
import { path as materialsPath } from "../materials/model";
import {
  addToBundle,
  createBundle,
  loadTarget,
  removeChange,
  saveDraft,
  submitApplication,
} from "./actions";
import s from "../materials/desk.module.css";

const MAX_LINKS = 12;
const AUTOSAVE_DELAY = 1200;
const NEXT_SAVE_DELAY = 250;
const SCREEN_PATH = "/workspace/create";

export type ChangeStart = {
  entityId: number;
  stamp: string;
  kind: "new" | "edit";
  targetId: number;
  targetName: string;
  values: Values;
  picture: Picture | null;
};

type Target = { id: number; name: string; type: string };

type Props = {
  world: number;
  worldName: string;
  appId: number;
  changes: ChangeStart[];
  targets: Target[];
  choices: { id: number; name: string; type: string }[];
  scopeWorlds: { id: number; name: string }[];
  owner: boolean;
  isEditor: boolean;
  canMultiverse: boolean;
  readOnly: boolean;
  stateLabel: string;
  revisionNote: string;
  /** v0.6.18 — куратор мира и выше правит заявку из очереди: одна заявка, без отправки. */
  curatorMode: boolean;
  /** Пакеты черновиков автора этого мира: «Добавить в пакет». */
  bundleOptions: { id: number; label: string }[];
  /** Одиночные черновики автора этого мира: «Создать пакет». */
  looseOptions: { id: number; name: string; type: string; summary: string }[];
  /** v0.6.22 — Администратор и Хранитель: правка канона применяется сразу, без очереди. */
  direct: boolean;
};

type Phase =
  | { kind: "idle" }
  | { kind: "working" }
  | { kind: "saved"; at: string }
  | { kind: "failed"; message: string };

type Change = ChangeStart & {
  key: string;
  token: string;
  picture: Picture | null;
  phase: Phase;
  loadingTarget?: boolean;
};

const emptyValues = (): Values => ({
  name: "",
  type: "event",
  visibility: "gm",
  summary: "",
  body: "",
  gameDate: "",
  scope: "world",
  affectedWorlds: [],
  tags: "",
  related: [],
  code: "",
  image: null,
  alt: "",
  // Заметки. Чужие поля сервер отбросит по field access коллекции.
  gmNotes: "",
  curatorNotes: "",
  ownerNotes: "",
});

const cloneValues = (v: Values): Values => ({
  ...v,
  affectedWorlds: [...(v.affectedWorlds ?? [])],
  related: (v.related ?? []).map((row) => ({ ...row })),
});

const clock = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

const newKey = () => `c${Math.random().toString(36).slice(2, 10)}`;

function creationToken(): string {
  try {
    const bytes = new Uint8Array(6);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    return `${Date.now().toString(16)}${Math.random().toString(16).slice(2, 8)}`
      .toLowerCase()
      .slice(0, 12);
  }
}

const scopeLabels: Record<string, string> = {
  world: "Внутримировое",
  crossworld: "Межмировое",
  multiverse: "Мультивселенское",
};

/** Текст без видимых знаков — пустое состояние редактора (как в серверном разборе). */
const canonBody = (value: string) => {
  const json = richJson(value);
  return richPlain(json).trim() ? json : "";
};

export function CreateForm({
  world,
  worldName,
  appId: initialAppId,
  changes: initialChanges,
  targets,
  choices,
  scopeWorlds,
  owner,
  isEditor,
  canMultiverse,
  readOnly,
  stateLabel,
  revisionNote,
  curatorMode,
  bundleOptions,
  looseOptions,
  direct,
}: Props) {
  const router = useRouter();

  const [changes, setChanges] = useState<Change[]>(() =>
    initialChanges.map((item, index) => ({
      ...item,
      values: cloneValues(item.values),
      // Ключ входит в id полей формы: он должен совпадать на сервере и в браузере,
      // иначе React ругается на расхождение гидратации (v0.6.22).
      key: item.entityId ? `e${item.entityId}` : `n${index}`,
      token: item.entityId ? "" : creationToken(),
      phase: { kind: "idle" },
    })),
  );
  const [appId, setAppId] = useState(initialAppId);
  const [status, setStatus] = useState<Phase>({ kind: "idle" });
  const [bundlePanel, setBundlePanel] = useState<"" | "add" | "new">("");
  const [bundlePick, setBundlePick] = useState(0);
  const [loosePick, setLoosePick] = useState<number[]>([]);
  const [bundleBusy, setBundleBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [sending, setSending] = useState(false);
  const [uploadingKey, setUploadingKey] = useState("");

  const changesRef = useRef(changes);
  const appIdRef = useRef(appId);
  const dirtyRef = useRef<Set<string>>(new Set());
  const timerRef = useRef<number | null>(null);
  const savingRef = useRef(false);
  const againRef = useRef(false);
  const readOnlyRef = useRef(readOnly);
  readOnlyRef.current = readOnly;

  const visOptions = Object.entries(visibilityLabels).filter(([key]) =>
    key === "owner" ? owner : key === "secret" ? isEditor : true,
  );
  const scopeOptions = Object.keys(scopeLabels).filter(
    (key) => key !== "multiverse" || canMultiverse,
  );

  function updateChange(key: string, patch: Partial<Change>) {
    const next = changesRef.current.map((c) =>
      c.key === key ? { ...c, ...patch } : c,
    );
    changesRef.current = next;
    setChanges(next);
  }

  function clearTimer() {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }

  function schedule(delay = AUTOSAVE_DELAY) {
    if (readOnlyRef.current) return;
    clearTimer();
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      void flush();
    }, delay);
  }

  async function saveOne(change: Change) {
    updateChange(change.key, { phase: { kind: "working" } });
    let result;
    try {
      result = await saveDraft({
        appId: appIdRef.current || undefined,
        world,
        curator: curatorMode || undefined,
        change: {
          entityId: change.entityId || undefined,
          stamp: change.stamp || undefined,
          token: change.token || undefined,
          kind: change.kind,
          targetId: change.kind === "edit" ? change.targetId : undefined,
          values: change.values,
        },
      });
    } catch {
      result = {
        error: "Нет связи с сервером. Текст остался в форме — повторим, когда связь вернётся.",
      };
    }
    if (result.error) {
      updateChange(change.key, {
        phase: { kind: "failed", message: result.error },
      });
      return false;
    }
    const created = !curatorMode && !appIdRef.current && result.appId;
    if (result.appId && result.appId !== appIdRef.current) {
      appIdRef.current = result.appId;
      setAppId(result.appId);
      if (created && typeof window !== "undefined")
        window.history.replaceState(null, "", `${SCREEN_PATH}?app=${result.appId}`);
    }
    updateChange(change.key, {
      entityId: Number(result.entityId) || change.entityId,
      stamp: String(result.stamp ?? change.stamp),
      token: "",
      phase: { kind: "saved", at: clock() },
    });
    return true;
  }

  async function flush() {
    if (readOnlyRef.current) return;
    if (savingRef.current) {
      againRef.current = true;
      return;
    }
    savingRef.current = true;
    setStatus({ kind: "working" });
    let failed = false;
    try {
      do {
        againRef.current = false;
        const keys = [...dirtyRef.current];
        dirtyRef.current.clear();
        for (const key of keys) {
          const change = changesRef.current.find((c) => c.key === key);
          if (!change) continue;
          if (!change.values.name.trim()) continue;
          const ok = await saveOne(change);
          if (!ok) failed = true;
        }
      } while (dirtyRef.current.size > 0 || againRef.current);
    } finally {
      savingRef.current = false;
    }
    setStatus(failed ? { kind: "idle" } : { kind: "saved", at: clock() });
    if (!failed && dirtyRef.current.size > 0) schedule(NEXT_SAVE_DELAY);
  }

  function apply(key: string, patch: Partial<Change>) {
    if (readOnlyRef.current) return;
    updateChange(key, { ...patch, phase: { kind: "working" } });
    dirtyRef.current.add(key);
    setNotice("");
    schedule();
  }

  function setValue(key: string, field: keyof Values, value: unknown) {
    const change = changesRef.current.find((c) => c.key === key);
    if (!change) return;
    apply(key, { values: { ...change.values, [field]: value } });
  }

  function changeBody(key: string, next: string) {
    const change = changesRef.current.find((c) => c.key === key);
    if (!change) return;
    const body = canonBody(next);
    if (body === canonBody(change.values.body)) return;
    setValue(key, "body", body);
  }

  /** Заметка: те же правила, что у основного текста. */
  function changeNote(
    key: string,
    field: "gmNotes" | "curatorNotes" | "ownerNotes",
    next: string,
  ) {
    const change = changesRef.current.find((c) => c.key === key);
    if (!change) return;
    const value = canonBody(next);
    if (value === canonBody(change.values[field] ?? "")) return;
    setValue(key, field, value);
  }

  function addNew() {
    if (readOnlyRef.current) return;
    const change: Change = {
      key: newKey(),
      token: creationToken(),
      entityId: 0,
      stamp: "",
      kind: "new",
      targetId: 0,
      targetName: "",
      values: emptyValues(),
      picture: null,
      phase: { kind: "idle" },
    };
    const next = [...changesRef.current, change];
    changesRef.current = next;
    setChanges(next);
    setNotice("");
  }

  function addEdit() {
    if (readOnlyRef.current) return;
    const change: Change = {
      key: newKey(),
      token: "",
      entityId: 0,
      stamp: "",
      kind: "edit",
      targetId: 0,
      targetName: "",
      values: emptyValues(),
      picture: null,
      phase: { kind: "idle" },
    };
    const next = [...changesRef.current, change];
    changesRef.current = next;
    setChanges(next);
    setNotice("");
  }

  async function chooseTarget(key: string, targetId: number) {
    if (!targetId) {
      updateChange(key, { targetId: 0, targetName: "" });
      return;
    }
    updateChange(key, { loadingTarget: true });
    setNotice("");
    const res = await loadTarget({ targetId, world });
    if (res.error || !res.values) {
      updateChange(key, { loadingTarget: false, targetId: 0, targetName: "" });
      setNotice(res.error ?? "Не удалось загрузить запись канона.");
      return;
    }
    updateChange(key, { loadingTarget: false });
    apply(key, {
      targetId,
      targetName: res.name ?? "",
      values: res.values,
      picture: res.picture ?? null,
    });
  }

  async function remove(key: string) {
    const change = changesRef.current.find((c) => c.key === key);
    if (!change) return;
    dirtyRef.current.delete(key);
    if (readOnlyRef.current || curatorMode) return;
    if (change.entityId && appIdRef.current) {
      const res = await removeChange({ appId: appIdRef.current, entityId: change.entityId });
      if (res.error) {
        setNotice(res.error);
        return;
      }
      if (res.appDeleted) {
        appIdRef.current = 0;
        setAppId(0);
        if (typeof window !== "undefined")
          window.history.replaceState(null, "", `${SCREEN_PATH}?world=${world}`);
      }
    }
    const next = changesRef.current.filter((c) => c.key !== key);
    changesRef.current = next;
    setChanges(next);
  }

  function addLink(key: string) {
    const change = changesRef.current.find((c) => c.key === key);
    if (!change || change.values.related.length >= MAX_LINKS) return;
    setValue(key, "related", [...change.values.related, { entity: 0, label: "" }]);
  }

  function setLink(key: string, index: number, patch: Partial<{ entity: number; label: string }>) {
    const change = changesRef.current.find((c) => c.key === key);
    if (!change) return;
    const next = change.values.related.map((row, i) =>
      i === index ? { ...row, ...patch } : row,
    );
    const keep =
      patch.entity && patch.entity > 0
        ? next.filter((row, i) => i === index || row.entity !== patch.entity)
        : next;
    setValue(key, "related", keep);
  }

  function dropLink(key: string, index: number) {
    const change = changesRef.current.find((c) => c.key === key);
    if (!change) return;
    setValue(
      key,
      "related",
      change.values.related.filter((_, i) => i !== index),
    );
  }

  async function pickImage(key: string, event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    const change = changesRef.current.find((c) => c.key === key);
    if (!file || !change || uploadingKey) return;
    setUploadingKey(key);
    setNotice("");
    const form = new FormData();
    form.set("file", file);
    form.set("world", String(world));
    form.set("visibility", change.values.visibility);
    form.set("alt", change.values.alt || change.values.name || "Изображение");
    try {
      const result = await sendPicture(form);
      if (!result.picture) {
        setNotice(result.error ?? "Не удалось загрузить изображение.");
        return;
      }
      updateChange(key, { picture: result.picture });
      apply(key, {
        values: {
          ...change.values,
          image: result.picture.id,
          alt: result.picture.alt || change.values.alt,
        },
      });
    } catch {
      setNotice("Не удалось загрузить изображение — попробуйте ещё раз.");
    } finally {
      setUploadingKey("");
    }
  }

  function dropImage(key: string) {
    const change = changesRef.current.find((c) => c.key === key);
    if (!change) return;
    updateChange(key, { picture: null });
    apply(key, { values: { ...change.values, image: null, alt: "" } });
  }

  function retry(key: string) {
    const change = changesRef.current.find((c) => c.key === key);
    if (!change) return;
    updateChange(key, { phase: { kind: "working" } });
    dirtyRef.current.add(key);
    schedule(0);
  }

  async function saveNow() {
    if (readOnlyRef.current) return;
    setNotice("");
    // Название без имени ещё не сохраняется — но остальное отправляем сразу.
    clearTimer();
    while (savingRef.current) await new Promise((r) => window.setTimeout(r, 80));
    await flush();
  }

  async function sendNow() {
    if (readOnlyRef.current || sending) return;
    clearTimer();
    setSending(true);
    setNotice("");
    try {
      const filled = changesRef.current.filter((c) => c.values.name.trim());
      if (!filled.length) {
        setNotice("Добавьте хотя бы одно изменение с названием.");
        return;
      }
      for (const c of filled) dirtyRef.current.add(c.key);
      while (savingRef.current) await new Promise((r) => window.setTimeout(r, 80));
      await flush();
      const failed = changesRef.current.find(
        (c) => c.phase.kind === "failed" && c.values.name.trim(),
      );
      if (failed) {
        setNotice("Не все изменения сохранились — исправьте ошибку и отправьте ещё раз.");
        return;
      }
      const current = appIdRef.current;
      if (!current) {
        setNotice("Не удалось сохранить заявку — попробуйте ещё раз.");
        return;
      }
      const res = await submitApplication({ appId: current });
      if (res.error) {
        setNotice(res.error);
        return;
      }
      router.push(`${materialsPath}?${direct ? "published=1" : "sent=1"}`);
      router.refresh();
    } finally {
      setSending(false);
    }
  }

  async function putInBundle() {
    if (bundleBusy || !bundlePick) return;
    setBundleBusy(true);
    setNotice("");
    try {
      clearTimer();
      while (savingRef.current) await new Promise((r) => window.setTimeout(r, 80));
      await flush();
      const res = await addToBundle({
        appId: appIdRef.current,
        bundleId: bundlePick,
      });
      if (res.error || !res.appId) {
        setNotice(res.error ?? "Не удалось добавить заявку в пакет.");
        return;
      }
      router.push(`${SCREEN_PATH}?app=${res.appId}`);
      router.refresh();
    } catch {
      setNotice("Нет связи с сервером — попробуйте ещё раз.");
    } finally {
      setBundleBusy(false);
    }
  }

  async function makeBundle() {
    if (bundleBusy || !loosePick.length) return;
    setBundleBusy(true);
    setNotice("");
    try {
      clearTimer();
      while (savingRef.current) await new Promise((r) => window.setTimeout(r, 80));
      await flush();
      const res = await createBundle({
        appId: appIdRef.current,
        appIds: loosePick,
      });
      if (res.error) {
        setNotice(res.error);
        return;
      }
      setLoosePick([]);
      setBundlePanel("");
      router.refresh();
    } catch {
      setNotice("Нет связи с сервером — попробуйте ещё раз.");
    } finally {
      setBundleBusy(false);
    }
  }

  useEffect(() => {
    const onOnline = () => {
      if (!readOnlyRef.current && dirtyRef.current.size > 0) void flush();
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => () => clearTimer(), []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <form
      className={`${s.form} ${s.appForm}`}
      onSubmit={(event) => {
        event.preventDefault();
        void saveNow();
      }}
    >
      <section className={s.card}>
        <h2>{readOnly ? stateLabel : "Заявка"}</h2>
        {readOnly && (
          <p className={s.hint}>
            Заявка отправлена Куратору — её можно смотреть, но менять пока нельзя.
            Если Куратор вернёт её на доработку, поля снова станут доступны.
          </p>
        )}
        {revisionNote && (
          <p className={s.flag} role="status">
            Комментарий Куратора: {revisionNote}
          </p>
        )}
        {curatorMode && (
          <p className={s.hint}>
            Заявка пришла на одобрение. Правка меняет только её содержимое: автор и
            стадия прежние, в канон заявка сама не уходит — решение принимается
            кнопкой «Канонизировать» в очереди.
          </p>
        )}
        {!curatorMode && (
          <p className={s.hint}>
            {direct
              ? "Администратор и Хранитель публикуют новые записи и правки канона сразу, без очереди. Межмировые и мультивселенские записи по-прежнему проходят согласование."
              : "В заявке может быть сколько угодно изменений: новые записи и правки записей канона. Куратор рассматривает заявку целиком."}
          </p>
        )}
        {status.kind === "working" && <p role="status">Сохраняем…</p>}
        {status.kind === "saved" && (
          <p role="status">Черновик сохранён в {status.at}</p>
        )}
        {notice && (
          <p role="alert" className={s.saveNote}>
            {notice}
          </p>
        )}
      </section>

      {changes.map((change, index) => {
        const values = change.values;
        const bodyId = `body-${change.key}`;
        const nameId = `name-${change.key}`;
        return (
          <section className={s.card} key={change.key}>
            <div className={`${s.editorBar} ${s.changeHead}`}>
              <small>
                {index + 1}.{" "}
                {change.kind === "edit"
                  ? change.targetId
                    ? `Правка записи «${change.targetName}»`
                    : "Правка записи канона"
                  : "Новая запись"}
              </small>
              <span className={s.saveBox} aria-live="polite">
                {change.phase.kind === "working" && (
                  <span role="status" className={s.saveOk}>
                    Сохраняем…
                  </span>
                )}
                {change.phase.kind === "saved" && (
                  <span role="status" className={s.saveOk}>
                    Сохранено{change.phase.at ? ` в ${change.phase.at}` : ""}
                  </span>
                )}
                {change.phase.kind === "failed" && (
                  <span role="alert" className={s.saveFail}>
                    {change.phase.message}
                  </span>
                )}
                <span className={s.saveActions}>
                  {change.phase.kind === "failed" && (
                    <button
                      type="button"
                      className={s.secondary}
                      onClick={() => retry(change.key)}
                    >
                      Повторить
                    </button>
                  )}
                  {!readOnly && !curatorMode && (
                    <button
                      type="button"
                      className={s.secondary}
                      onClick={() => void remove(change.key)}
                    >
                      Убрать изменение
                    </button>
                  )}
                </span>
              </span>
            </div>

            {change.kind === "edit" && !change.targetId ? (
              <label>
                Какую запись канона меняем?
                <select
                  value={0}
                  disabled={change.loadingTarget}
                  onChange={(event) =>
                    void chooseTarget(change.key, Number(event.target.value))
                  }
                >
                  <option value={0}>
                    {change.loadingTarget ? "Загружаем запись…" : "— выберите запись —"}
                  </option>
                  {targets.map((target) => (
                    <option key={target.id} value={target.id}>
                      {entityTypes.find((t) => t.value === target.type)?.glyph ?? "·"}{" "}
                      {target.name}
                    </option>
                  ))}
                </select>
                <span className={s.hint}>
                  Пока правка не одобрена Куратором, канон не меняется. В форме
                  откроются поля записи — измените нужное и отправьте заявку.
                </span>
              </label>
            ) : (
              <>
                {change.kind === "edit" && (
                  <p className={s.hint}>
                    Это правка записи канона «{change.targetName}».{" "}
                    {direct
                      ? "Изменения сразу попадут в канон — запись обновится без очереди."
                      : "Изменённая версия появится в энциклопедии только после одобрения Куратора."}
                  </p>
                )}
                <label>
                  Название
                  <input
                    name="name"
                    id={nameId}
                    required
                    maxLength={160}
                    value={values.name}
                    disabled={readOnly}
                    onChange={(event) =>
                      setValue(change.key, "name", event.target.value)
                    }
                    placeholder="Например, Экспедиция за пределы Горизонта"
                  />
                </label>
                <div className={s.pair}>
                  <label>
                    Тип записи
                    <select
                      name="type"
                      value={values.type}
                      disabled={readOnly}
                      onChange={(event) =>
                        setValue(change.key, "type", event.target.value)
                      }
                    >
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
                      disabled={readOnly}
                      onChange={(event) =>
                        setValue(change.key, "visibility", event.target.value)
                      }
                    >
                      {values.visibility &&
                        !visOptions.some(([key]) => key === values.visibility) && (
                          <option value={values.visibility} disabled>
                            {(visibilityLabels as Record<string, string>)[
                              values.visibility
                            ] ?? values.visibility}{" "}
                            — недоступно вам
                          </option>
                        )}
                      {visOptions.map(([key, text]) => (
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
                    disabled={readOnly}
                    onChange={(event) =>
                      setValue(change.key, "summary", event.target.value)
                    }
                  />
                </label>
                <div className={s.pair}>
                  <label>
                    Дата игры
                    <input
                      name="gameDate"
                      type="date"
                      value={values.gameDate}
                      disabled={readOnly}
                      onChange={(event) =>
                        setValue(change.key, "gameDate", event.target.value)
                      }
                    />
                  </label>
                  <label>
                    Метки (через запятую)
                    <input
                      name="tags"
                      maxLength={240}
                      value={values.tags}
                      disabled={readOnly}
                      onChange={(event) =>
                        setValue(change.key, "tags", event.target.value)
                      }
                    />
                  </label>
                </div>
                <div className={s.pair}>
                  <label>
                    Масштаб записи
                    <select
                      name="scope"
                      value={values.scope}
                      disabled={readOnly}
                      onChange={(event) => {
                        const scope = event.target.value;
                        setValue(change.key, "scope", scope);
                      }}
                    >
                      {values.scope && !scopeOptions.includes(values.scope) && (
                        <option value={values.scope} disabled>
                          {scopeLabels[values.scope] ?? values.scope} — недоступно вам
                        </option>
                      )}
                      {scopeOptions.map((key) => (
                        <option key={key} value={key}>
                          {scopeLabels[key]}
                        </option>
                      ))}
                    </select>
                  </label>
                  {isEditor && (
                    <label>
                      Код записи (ведёт Куратор и выше)
                      <input
                        name="code"
                        maxLength={40}
                        value={values.code ?? ""}
                        disabled={readOnly}
                        onChange={(event) =>
                          setValue(change.key, "code", event.target.value)
                        }
                      />
                    </label>
                  )}
                </div>
                {values.scope === "crossworld" && (
                  <fieldset className={s.links}>
                    <legend className={s.legend}>
                      Затронутые миры: их Кураторы согласуют изменение
                    </legend>
                    {scopeWorlds
                      .filter((w) => w.id !== world)
                      .map((w) => {
                        const checked = values.affectedWorlds.includes(w.id);
                        return (
                          <label key={w.id} className={s.check}>
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={readOnly}
                              onChange={() => {
                                const next = checked
                                  ? values.affectedWorlds.filter((id) => id !== w.id)
                                  : [...values.affectedWorlds, w.id];
                                setValue(change.key, "affectedWorlds", next);
                              }}
                            />
                            <span>{w.name}</span>
                          </label>
                        );
                      })}
                  </fieldset>
                )}
                <div className={s.textField}>
                  <span id={bodyId} className={s.legend}>
                    Основной текст
                  </span>
                  <RichEditor
                    key={`${change.key}:${change.kind === "edit" && !change.targetId ? "pick" : "edit"}`}
                    initialBody={values.body}
                    onChange={(body) => changeBody(change.key, body)}
                    disabled={readOnly}
                    labelledBy={bodyId}
                  />
                  <p className={s.hint}>
                    Скрытый фрагмент: выделите текст в одном абзаце и нажмите
                    «🔒 Скрытый фрагмент». Такой текст увидит только тот, кому вы
                    откроете его в «Доступах».
                  </p>
                </div>

                <div className={s.textField}>
                  <span id={`gm-${change.key}`} className={s.legend}>
                    Мастерская
                  </span>
                  <RichEditor
                    key={`gm-${change.key}`}
                    initialBody={values.gmNotes ?? ""}
                    onChange={(next) => changeNote(change.key, "gmNotes", next)}
                    disabled={readOnly}
                    labelledBy={`gm-${change.key}`}
                  />
                  <p className={s.hint}>
                    Видна только команде мира, Администратору и Хранителю. Правка Мастера
                    уходит в предложение, Куратора — применяется сразу.
                  </p>
                </div>
                {isEditor && (
                  <div className={s.textField}>
                    <span id={`secret-${change.key}`} className={s.legend}>
                      Секретная
                    </span>
                    <RichEditor
                      key={`secret-${change.key}`}
                      initialBody={values.curatorNotes ?? ""}
                      onChange={(next) =>
                        changeNote(change.key, "curatorNotes", next)
                      }
                      disabled={readOnly}
                      labelledBy={`secret-${change.key}`}
                    />
                    <p className={s.hint}>
                      Видна только Куратору мира, Администратору и Хранителю.
                      Правка применяется сразу, без предложения и очереди.
                    </p>
                  </div>
                )}
                {owner && (
                  <div className={s.textField}>
                    <span id={`owner-${change.key}`} className={s.legend}>
                      Тайна
                    </span>
                    <RichEditor
                      key={`owner-${change.key}`}
                      initialBody={values.ownerNotes ?? ""}
                      onChange={(next) => changeNote(change.key, "ownerNotes", next)}
                      disabled={readOnly}
                      labelledBy={`owner-${change.key}`}
                    />
                    <p className={s.hint}>
                      Видна только Хранителю. Сохраняется сразу.
                    </p>
                  </div>
                )}

                <fieldset className={s.links}>
                  <legend className={s.legend}>Связанные записи</legend>
                  {values.related.map((row, linkIndex) => (
                    <div className={s.linkRow} key={linkIndex}>
                      <select
                        aria-label="Связанная запись"
                        value={row.entity}
                        disabled={readOnly}
                        onChange={(event) =>
                          setLink(change.key, linkIndex, {
                            entity: Number(event.target.value),
                          })
                        }
                      >
                        <option value={0}>— выберите запись —</option>
                        {choices.map((choice) => (
                          <option key={choice.id} value={choice.id}>
                            {entityTypes.find((t) => t.value === choice.type)?.glyph ?? "·"}{" "}
                            {choice.name}
                          </option>
                        ))}
                      </select>
                      <input
                        aria-label="Подпись связи"
                        maxLength={60}
                        value={row.label}
                        disabled={readOnly}
                        onChange={(event) =>
                          setLink(change.key, linkIndex, { label: event.target.value })
                        }
                        placeholder="Место службы, брат, соперник…"
                      />
                      <button
                        type="button"
                        className={s.secondary}
                        disabled={readOnly}
                        onClick={() => dropLink(change.key, linkIndex)}
                      >
                        Убрать
                      </button>
                    </div>
                  ))}
                  {!readOnly && values.related.length < MAX_LINKS && (
                    <button
                      type="button"
                      className={s.secondary}
                      disabled={!choices.length}
                      onClick={() => addLink(change.key)}
                    >
                      Добавить связь
                    </button>
                  )}
                </fieldset>

                <div className={s.picture}>
                  <span className={s.legend}>Изображение</span>
                  {change.picture ? (
                    <>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        className={s.thumb}
                        src={change.picture.url}
                        alt={change.picture.alt}
                      />
                      {!readOnly && (
                        <div className={s.pictureBar}>
                          <button
                            type="button"
                            className={s.secondary}
                            onClick={() => dropImage(change.key)}
                          >
                            Удалить изображение
                          </button>
                        </div>
                      )}
                    </>
                  ) : readOnly ? (
                    <p className={s.hint}>Изображения нет.</p>
                  ) : (
                    <label>
                      {uploadingKey === change.key
                        ? "Загрузка…"
                        : "Выбрать файл · JPEG, PNG, WebP, AVIF, GIF · до 8 МБ"}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp,image/avif,image/gif"
                        disabled={!!uploadingKey}
                        onChange={(event) => void pickImage(change.key, event)}
                      />
                    </label>
                  )}
                </div>
              </>
            )}
          </section>
        );
      })}

      {!readOnly && curatorMode && (
        <div className={s.formActions}>
          <button type="button" className={s.cta} disabled={sending} onClick={() => void saveNow()}>
            Сохранить правку
          </button>
          <p className={s.hint}>
            Правка сохраняется сама, пока вы вводите текст. Стадия заявки и автор не
            меняются.
          </p>
        </div>
      )}
      {!readOnly && !curatorMode && (
        <>
          <div className={s.actionGrid}>
            <div className={s.addBar}>
              <button type="button" className={s.secondary} onClick={addNew}>
                ＋ Новая запись
              </button>
              <button type="button" className={s.secondary} onClick={addEdit}>
                ＋ Правка записи канона
              </button>
            </div>
            <div className={s.formActions}>
              <button type="button" className={s.secondary} disabled={sending} onClick={() => void saveNow()}>
                Сохранить черновик
              </button>
              <button type="button" className={s.cta} disabled={sending} onClick={() => void sendNow()}>
                {sending
                  ? "Отправляем…"
                  : direct
                    ? changes.some((item) => item.kind === "edit")
                      ? "Сохранить в каноне"
                      : "Опубликовать в каноне"
                    : "Отправить на рассмотрение"}
              </button>
            </div>
            {!direct && appId > 0 && (
              <div className={s.addBar}>
                <button
                  type="button"
                  className={s.secondary}
                  aria-pressed={bundlePanel === "add"}
                  onClick={() =>
                    setBundlePanel(bundlePanel === "add" ? "" : "add")
                  }
                >
                  Добавить в пакет
                </button>
                <button
                  type="button"
                  className={s.secondary}
                  aria-pressed={bundlePanel === "new"}
                  onClick={() =>
                    setBundlePanel(bundlePanel === "new" ? "" : "new")
                  }
                >
                  Создать пакет
                </button>
              </div>
            )}
          </div>
          {!direct && appId > 0 && bundlePanel === "add" && (
            <section className={s.card}>
              <h2>Добавить в пакет</h2>
              <p className={s.hint}>
                Пакет — это группировка черновиков. Выберите пакет черновиков
                этого мира: текущая заявка встанет в него, остальные заявки пакета
                не меняются.
              </p>
              {bundleOptions.length ? (
                <>
                  <label>
                    Пакет
                    <select
                      value={bundlePick}
                      onChange={(event) =>
                        setBundlePick(Number(event.target.value))
                      }
                    >
                      <option value={0}>— выберите пакет —</option>
                      {bundleOptions.map((row) => (
                        <option key={row.id} value={row.id}>
                          {row.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className={s.formActions}>
                    <button
                      type="button"
                      className={s.cta}
                      disabled={!bundlePick || bundleBusy}
                      onClick={() => void putInBundle()}
                    >
                      {bundleBusy ? "Добавляем…" : "Добавить в пакет"}
                    </button>
                  </div>
                </>
              ) : (
                <p className={s.hint}>
                  Пакетов черновиков пока нет — соберите новый кнопкой «Создать
                  пакет».
                </p>
              )}
            </section>
          )}
          {!direct && appId > 0 && bundlePanel === "new" && (
            <section className={s.card}>
              <h2>Создать пакет</h2>
              <p className={s.hint}>
                Отметьте одиночные черновики этого мира — вместе с текущей заявкой
                они станут одним пакетом и уйдут Куратору одним решением.
              </p>
              {looseOptions.length ? (
                <>
                  <div className={s.checkList}>
                    {looseOptions.map((row) => {
                      const info = entityTypes.find((t) => t.value === row.type);
                      return (
                        <label key={row.id} className={s.checkRow}>
                          <input
                            type="checkbox"
                            checked={loosePick.includes(row.id)}
                            onChange={(event) =>
                              setLoosePick((prev) =>
                                event.target.checked
                                  ? [...prev, row.id]
                                  : prev.filter((id) => id !== row.id),
                              )
                            }
                          />
                          <span className={s.checkBody}>
                            <span className={s.checkName}>
                              <span aria-hidden="true">{info?.glyph ?? "·"}</span>{" "}
                              {row.name}
                              <i> · {info?.singular ?? "Запись"}</i>
                            </span>
                            {row.summary && (
                              <small className={s.checkNote}>{row.summary}</small>
                            )}
                            <small className={s.checkMeta}>
                              Заявка-черновик · {worldName}
                            </small>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                  <div className={s.formActions}>
                    <button
                      type="button"
                      className={s.cta}
                      disabled={!loosePick.length || bundleBusy}
                      onClick={() => void makeBundle()}
                    >
                      {bundleBusy ? "Собираем…" : "Создать пакет"}
                    </button>
                  </div>
                </>
              ) : (
                <p className={s.hint}>
                  Других одиночных черновиков этого мира нет — добавьте записи в
                  эту заявку.
                </p>
              )}
            </section>
          )}
          <p className={s.hint}>
            Черновик сохраняется сам, пока вы вводите текст. Отправка уходит Куратору
            со всеми изменениями сразу — после неё заявку можно смотреть, но менять
            только после возврата на доработку.
          </p>
        </>
      )}
      {readOnly && (
        <div className={s.formActions}>
          <a className={s.cta} href={materialsPath}>
            К моим заявкам
          </a>
        </div>
      )}
    </form>
  );
}
