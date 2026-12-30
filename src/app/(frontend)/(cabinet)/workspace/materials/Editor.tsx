"use client";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { entityType, entityTypes, visibilityLabels } from "@/lib/entities";
import {
  write,
  type Conflict,
  type Picture,
  type Result,
  type Save,
  type Values,
} from "./actions";
import { sendPicture } from "./pictureClient";
import { DeleteButton } from "./DeleteButton";
import { changesOnly, lineDiff, textDiffers } from "./diff";
import { richJson, richPlain } from "@/lib/richDoc";
import { RichEditor } from "./RichEditor";
import { path } from "./model";
import s from "./desk.module.css";

const MAX_LINKS = 12;
/** EDIT-01 · DATA: автосохранение ждёт паузу ввода. */
const AUTOSAVE_DELAY = 1200;
/** Короткая пауза перед следующей записью, если во время сохранения пришли новые правки. */
const NEXT_SAVE_DELAY = 250;

type Initial = {
  id: number;
  stamp: string;
  name: string;
  type: string;
  visibility: string;
  summary: string;
  body: string;
  gameDate: string;
  scope: string;
  affectedWorlds: number[];
  tags: string;
  related: { entity: number; label: string }[];
  code: string;
  picture: Picture | null;
  /** Заметки: JSON Lexical. Передаются только те, что доступны пользователю по роли. */
  gmNotes?: string;
  curatorNotes?: string;
  ownerNotes?: string;
};

/** Какие заметки показывать и редактировать: Мастерская — команде мира,
 * Секретная — Куратору мира и выше, Тайна — Хранителю. */
export type NoteAccess = { gm: boolean; secret: boolean; owner: boolean };
type NoteKey = "gmNotes" | "curatorNotes" | "ownerNotes";

/** Состояние сохранения (EDIT-01 · UX §5). */
type Phase =
  | { kind: "idle" }
  | { kind: "working" }
  | { kind: "saved"; at: string }
  | { kind: "failed"; message: string; blocked: boolean }
  | { kind: "conflict"; conflict: Conflict; message: string };

type Snap = { values: Values; preview: Picture | null };

const cloneValues = (v: Values): Values => ({
  ...v,
  affectedWorlds: [...(v.affectedWorlds ?? [])],
  related: (v.related ?? []).map((row) => ({ ...row })),
});

const initialValues = (initial?: Initial, notes?: NoteAccess): Values => ({
  name: initial?.name ?? "",
  type: initial?.type ?? "event",
  visibility: initial?.visibility ?? "gm",
  summary: initial?.summary ?? "",
  body: initial?.body ?? "",
  gameDate: initial?.gameDate ?? "",
  scope: initial?.scope ?? "world",
  affectedWorlds: initial?.affectedWorlds ?? [],
  tags: initial?.tags ?? "",
  related: initial?.related ?? [],
  code: initial?.code ?? "",
  image: initial?.picture?.id ?? null,
  alt: initial?.picture?.alt ?? "",
  // Поле заметки отсутствует в запросе, если заметка недоступна: сервер такое поле не тронет.
  ...(notes?.gm ? { gmNotes: initial?.gmNotes ?? "" } : {}),
  ...(notes?.secret ? { curatorNotes: initial?.curatorNotes ?? "" } : {}),
  ...(notes?.owner ? { ownerNotes: initial?.ownerNotes ?? "" } : {}),
});

const clock = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/**
 * Ключ создания записи (EDIT-01 · DATA): повтор первого запроса после потери ответа
 * не заводит второй документ — сервер находит черновик по суффиксу ключа в slug.
 */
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

/** Сравнение с новой версией при конфликте: отличия по полям и построчно по тексту. */
function ConflictView({
  conflict,
  mine,
  choices,
  worlds,
  canCode,
  onRetry,
  onAdopt,
  onHide,
}: {
  conflict: Conflict;
  mine: Values;
  choices: { id: number; name: string; type: string }[];
  worlds: { id: number; name: string }[];
  canCode: boolean;
  onRetry: () => void;
  onAdopt: () => void;
  onHide: () => void;
}) {
  const cv = conflict.values;
  const pairs: { label: string; mine: string; theirs: string }[] = [
    { label: "Название", mine: mine.name, theirs: cv.name },
    { label: "Краткое описание", mine: mine.summary, theirs: cv.summary },
    {
      label: "Тип записи",
      mine: entityType(mine.type)?.singular ?? mine.type,
      theirs: entityType(cv.type)?.singular ?? cv.type,
    },
    {
      label: "Видимость",
      mine: (visibilityLabels as Record<string, string>)[mine.visibility] ?? mine.visibility,
      theirs: (visibilityLabels as Record<string, string>)[cv.visibility] ?? cv.visibility,
    },
    { label: "Дата игры", mine: mine.gameDate || "—", theirs: cv.gameDate || "—" },
    { label: "Метки", mine: mine.tags, theirs: cv.tags },
    {
      label: "Масштаб события",
      mine: scopeLabels[mine.scope] ?? mine.scope,
      theirs: scopeLabels[cv.scope] ?? cv.scope,
    },
  ];
  if (canCode) pairs.push({ label: "Код записи", mine: mine.code ?? "", theirs: cv.code ?? "" });

  const worldName = (id: number) =>
    worlds.find((w) => w.id === id)?.name ?? `Мир №${id}`;
  const affected = (list: number[]) =>
    [...list]
      .map(worldName)
      .sort((a, b) => a.localeCompare(b, "ru"))
      .join(", ");
  pairs.push({
    label: "Затронутые миры",
    mine: affected(mine.affectedWorlds ?? []),
    theirs: affected(cv.affectedWorlds ?? []),
  });

  const choiceName = (id: number) =>
    choices.find((c) => c.id === id)?.name ?? `Запись №${id}`;
  const relatedText = (rows: { entity: number; label: string }[]) =>
    rows
      .filter((row) => row.entity > 0)
      .map((row) => `${choiceName(row.entity)}${row.label ? ` (${row.label})` : ""}`)
      .sort((a, b) => a.localeCompare(b, "ru"))
      .join(", ");
  pairs.push({
    label: "Связанные записи",
    mine: relatedText(mine.related ?? []),
    theirs: relatedText(cv.related ?? []),
  });

  const changed = pairs.filter((p) => p.mine !== p.theirs);
  const mineBody = richJson(mine.body);
  const theirBody = richJson(cv.body);
  const textChanged = mineBody !== theirBody;
  const mineText = richPlain(mineBody);
  const theirText = richPlain(theirBody);
  const linesChanged = textDiffers(mineText, theirText);
  const rows = linesChanged ? changesOnly(lineDiff(mineText, theirText), 2) : [];

  return (
    <section className={s.compare} aria-label="Сравнение версий">
      <h3>Сравнение с новой версией</h3>
      <p className={s.hint}>
        Ваш текст остался в форме. Ничего не перезаписывается, пока вы не выберете действие.
      </p>

      {changed.length > 0 && (
        <dl className={s.diffList}>
          {changed.map((p) => (
            <div className={s.diffField} key={p.label}>
              <dt>{p.label}</dt>
              <dd>
                <span className={s.diffMine}>У вас: {p.mine || "—"}</span>
                <span className={s.diffTheirs}>В новой версии: {p.theirs || "—"}</span>
              </dd>
            </div>
          ))}
        </dl>
      )}

      {textChanged && !linesChanged && (
        <p className={s.hint}>
          Текст совпадает — различается только оформление. Если повторить запись со
          своими полями, сервер сохранит вашу разметку.
        </p>
      )}

      {linesChanged && (
        <div className={s.diffText}>
          <p className={s.hint}>
            Основной текст: <span aria-hidden="true">−</span> только у вас ·{" "}
            <span aria-hidden="true">+</span> только в новой версии · = совпадает
          </p>
          <ol className={s.diffLines}>
            {rows.map((row, index) => {
              if (row.kind === "gap")
                return (
                  <li key={index} className={s.diffGap} aria-label="пропуск">
                    …
                  </li>
                );
              const mark = row.kind === "mine" ? "−" : row.kind === "theirs" ? "+" : "=";
              const what =
                row.kind === "mine"
                  ? "только у вас"
                  : row.kind === "theirs"
                    ? "только в новой версии"
                    : "совпадает";
              return (
                <li key={index} className={s[`diff_${row.kind}`]}>
                  <span aria-hidden="true">{mark} </span>
                  <span className={s.srOnly}>{what}: </span>
                  {row.text || " "}
                </li>
              );
            })}
          </ol>
        </div>
      )}

      {!changed.length && !textChanged && (
        <p className={s.hint}>
          Поля формы совпадают с новой версией — изменилось только служебное состояние записи.
        </p>
      )}

      <div className={s.compareActions}>
        <button type="button" className={s.secondary} onClick={onRetry}>
          Повторить с моим текстом
        </button>
        <button type="button" className={s.secondary} onClick={onAdopt}>
          Взять новую версию
        </button>
        <button type="button" className={s.secondary} onClick={onHide}>
          Скрыть сравнение
        </button>
      </div>
    </section>
  );
}

export function Editor({
  world,
  auto,
  owner,
  canCode,
  canMultiverse,
  worlds,
  choices,
  initial,
  proposalFor,
  notes,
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
  /** REV-01: id канонической записи, к которой создаётся предложение (только для новой записи). */
  proposalFor?: number;
  /** Заметки записи: какие из них видны и доступны для правки. */
  notes: NoteAccess;
}) {
  const router = useRouter();
  const picker = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const stayRef = useRef<HTMLButtonElement>(null);
  const lastFieldRef = useRef<HTMLElement | null>(null);
  const pendingFocusRef = useRef<{ el: HTMLElement; selection: [number, number] | null } | null>(
    null,
  );
  const titleId = useId();
  const bodyLabelId = useId();
  const gmLabelId = useId();
  const secretLabelId = useId();
  const ownerLabelId = useId();

  const [values, setValues] = useState<Values>(() => initialValues(initial, notes));
  const [preview, setPreview] = useState<Picture | null>(initial?.picture ?? null);
  const [imageTouched, setImageTouched] = useState(false);
  const [meta, setMeta] = useState({ id: initial?.id ?? 0, stamp: initial?.stamp ?? "" });
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [expanded, setExpanded] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [showDiff, setShowDiff] = useState(false);
  const [editorEpoch, setEditorEpoch] = useState(0);
  const [leaveHref, setLeaveHref] = useState<string | null>(null);
  const [pictureError, setPictureError] = useState("");
  const [done, setDone] = useState("");
  const [, startTransition] = useTransition();

  // Зеркала состояния для обработчиков и таймеров: один запрос за раз, ответ
  // привязывается к отправленной ревизии (EDIT-01 · DATA, конкурентное редактирование).
  const tokenRef = useRef<string>(initial?.id ? "" : creationToken());
  const revRef = useRef(0);
  const ackedRef = useRef(0);
  const blockedRef = useRef(false);
  const sendingRef = useRef(false);
  const retryActionRef = useRef<"save" | "send">("save");
  const valuesRef = useRef(values);
  const previewRef = useRef(preview);
  const imageTouchedRef = useRef(false);
  const metaRef = useRef(meta);
  const timerRef = useRef<number | null>(null);
  const inFlightRef = useRef<Promise<Result | null> | null>(null);
  const savedRef = useRef<Snap>({
    values: cloneValues(initialValues(initial, notes)),
    preview: initial?.picture ?? null,
  });
  const flushRef = useRef<() => Promise<Result | null>>(async () => null);

  valuesRef.current = values;
  previewRef.current = preview;
  metaRef.current = meta;
  imageTouchedRef.current = imageTouched;

  const locked = uploading || sending;
  // Пока не решён конфликт или отказ в правах — отправлять и сохранять рано.
  const blockedNow =
    phase.kind === "conflict" || (phase.kind === "failed" && phase.blocked);
  const isDirty = () => revRef.current !== ackedRef.current || imageTouchedRef.current;

  function clearTimer() {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }

  function queue(delay: number) {
    if (blockedRef.current || sendingRef.current) return;
    clearTimer();
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      void flushRef.current();
    }, delay);
  }

  function rememberId(id: number) {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("id") === String(id)) return;
    url.searchParams.delete("new");
    url.searchParams.delete("saved");
    url.searchParams.set("id", String(id));
    window.history.replaceState(window.history.state, "", url.toString());
  }

  function payloadFor(send: boolean): Save {
    const v = valuesRef.current;
    const m = metaRef.current;
    return {
      id: m.id,
      world,
      stamp: m.stamp,
      send,
      ...(m.id ? {} : { token: tokenRef.current }),
      ...(m.id || !proposalFor ? {} : { proposalFor }),
      // Не переданное изображение означает «оставить»; явное удаление — отдельная операция.
      values: { ...cloneValues(v), image: imageTouchedRef.current ? v.image : undefined },
    };
  }

  async function runOnce(): Promise<Result> {
    const revAtSend = revRef.current;
    const snapshot: Snap = {
      values: cloneValues(valuesRef.current),
      preview: previewRef.current,
    };
    const touchedAtSend = imageTouchedRef.current;
    setPhase({ kind: "working" });

    let result: Result;
    try {
      result = await write(payloadFor(false));
    } catch {
      result = { error: "Нет связи с сервером. Проверьте сеть и повторите." };
    }

    if (result.error) {
      retryActionRef.current = "save";
      if (result.reason === "conflict" && result.conflict) {
        blockedRef.current = true;
        setShowDiff(false);
        setPhase({ kind: "conflict", conflict: result.conflict, message: result.error });
        return result;
      }
      if (result.reason === "denied") blockedRef.current = true;
      setPhase({
        kind: "failed",
        message: result.error,
        blocked: result.reason === "denied",
      });
      return result;
    }

    if (!result.id || !result.stamp) {
      retryActionRef.current = "save";
      setPhase({
        kind: "failed",
        message: "Не удалось сохранить. Попробуйте ещё раз.",
        blocked: false,
      });
      return result;
    }

    // Ответ привязан к отправленному состоянию: штамп обновляем всегда, а «Сохранено»
    // показываем, только если после отправки ничего не изменилось.
    const nextMeta = { id: result.id, stamp: result.stamp };
    metaRef.current = nextMeta;
    setMeta(nextMeta);
    rememberId(result.id);

    if (revRef.current === revAtSend) {
      ackedRef.current = revAtSend;
      savedRef.current = snapshot;
      if (touchedAtSend) {
        imageTouchedRef.current = false;
        setImageTouched(false);
      }
      setPhase({ kind: "saved", at: clock() });
    } else {
      // Более поздний ввод не считается сохранённым по раннему ответу.
      setPhase({ kind: "working" });
    }
    return result;
  }

  async function flush(): Promise<Result | null> {
    clearTimer();
    if (blockedRef.current || sendingRef.current) return null;
    // Не более одной записи одновременно для документа: ждём идущую.
    for (;;) {
      const current = inFlightRef.current;
      if (!current) break;
      try {
        await current;
      } catch {
        // состояние разбираем ниже
      }
      if (blockedRef.current || sendingRef.current) return null;
    }
    if (blockedRef.current || sendingRef.current || !isDirty()) return null;
    const run = runOnce();
    inFlightRef.current = run;
    let result: Result | null = null;
    try {
      result = await run;
    } finally {
      if (inFlightRef.current === run) inFlightRef.current = null;
    }
    // Если, пока шла запись, пришли новые правки — сохраняем их следом.
    if (result && !result.error && !blockedRef.current && isDirty())
      queue(NEXT_SAVE_DELAY);
    return result;
  }
  flushRef.current = flush;

  /** Любая правка формы: ревизия растёт, автосохранение встаёт в очередь после паузы. */
  function apply(next: Values, image = false) {
    valuesRef.current = next;
    revRef.current += 1;
    setValues(next);
    if (image) {
      imageTouchedRef.current = true;
      setImageTouched(true);
    }
    setDone("");
    if (blockedRef.current) return;
    setPhase((p) => (p.kind === "conflict" ? p : { kind: "working" }));
    queue(AUTOSAVE_DELAY);
  }

  const field =
    (key: keyof Values) =>
    (
      event: React.ChangeEvent<
        HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
      >,
    ) => {
      apply({ ...valuesRef.current, [key]: event.target.value });
    };

  function addLink() {
    if (locked || valuesRef.current.related.length >= MAX_LINKS) return;
    apply({
      ...valuesRef.current,
      related: [...valuesRef.current.related, { entity: 0, label: "" }],
    });
  }

  function setLink(index: number, patch: Partial<{ entity: number; label: string }>) {
    const next = valuesRef.current.related.map((row, i) =>
      i === index ? { ...row, ...patch } : row,
    );
    // Одну и ту же запись вторая строка не выбирает — остаётся одна.
    const keep =
      patch.entity && patch.entity > 0
        ? next.filter((row, i) => i === index || row.entity !== patch.entity)
        : next;
    apply({ ...valuesRef.current, related: keep });
  }

  function dropLink(index: number) {
    apply({
      ...valuesRef.current,
      related: valuesRef.current.related.filter((_, i) => i !== index),
    });
  }

  async function pick(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || locked) return;
    setUploading(true);
    setPictureError("");
    const body = new FormData();
    body.set("file", file);
    body.set("world", String(world));
    body.set("visibility", valuesRef.current.visibility);
    body.set("alt", valuesRef.current.alt || valuesRef.current.name);
    const result = await sendPicture(body);
    setUploading(false);
    if (!result.picture) {
      setPictureError(
        result.error ?? "Не удалось загрузить изображение.",
      );
      return;
    }
    setPreview(result.picture);
    previewRef.current = result.picture;
    apply(
      {
        ...valuesRef.current,
        image: result.picture.id,
        alt: result.picture.alt || valuesRef.current.alt,
      },
      true,
    );
  }

  function drop() {
    if (locked) return;
    setPreview(null);
    previewRef.current = null;
    apply({ ...valuesRef.current, image: null, alt: "" }, true);
  }

  /**
   * Правка основного текста из редактора. Состояние Lexical канонизируем тем же
   * разбором, что и сервер: документ без видимого текста равен "".
   */
  function changeBody(next: string) {
    const canon = (value: string) => {
      const json = richJson(value);
      return richPlain(json).trim() ? json : "";
    };
    const body = canon(next);
    if (body === canon(valuesRef.current.body)) return;
    apply({ ...valuesRef.current, body });
  }

  /** Заметка: то же правило, что и у основного текста — пустой редактор это пустая строка. */
  function changeNote(key: NoteKey, next: string) {
    const canon = (value: string) => {
      const json = richJson(value);
      return richPlain(json).trim() ? json : "";
    };
    const value = canon(next);
    if (value === canon(valuesRef.current[key] ?? "")) return;
    apply({ ...valuesRef.current, [key]: value });
  }

  /** Ручное сохранение черновика: та же очередь, что и у автосохранения. */
  async function saveDraft() {
    if (sending) return;
    setDone("");
    if (blockedRef.current) return;
    clearTimer();
    await flushRef.current();
  }

  /** Отправка: сначала дожидаемся последнего автосохранения, затем одна отправка. */
  async function sendNow() {
    if (locked || blockedRef.current) return;
    setSending(true);
    setDone("");
    clearTimer();
    sendingRef.current = true;
    while (inFlightRef.current) {
      try {
        await inFlightRef.current;
      } catch {
        // состояние смотрим после ожидания
      }
    }
    if (blockedRef.current) {
      sendingRef.current = false;
      setSending(false);
      return;
    }

    let result: Result;
    try {
      result = await write(payloadFor(true));
    } catch {
      result = { error: "Нет связи с сервером. Проверьте сеть и повторите." };
    }
    sendingRef.current = false;
    setSending(false);

    if (result.error) {
      retryActionRef.current = "send";
      if (result.reason === "conflict" && result.conflict) {
        blockedRef.current = true;
        setShowDiff(false);
        setPhase({ kind: "conflict", conflict: result.conflict, message: result.error });
        return;
      }
      if (result.reason === "denied") blockedRef.current = true;
      setPhase({
        kind: "failed",
        message: result.error,
        blocked: result.reason === "denied",
      });
      return;
    }

    if (result.id && result.stamp) {
      const nextMeta = { id: result.id, stamp: result.stamp };
      metaRef.current = nextMeta;
      setMeta(nextMeta);
    }
    ackedRef.current = revRef.current;
    imageTouchedRef.current = false;
    setImageTouched(false);
    retryActionRef.current = "save";
    setPhase({ kind: "saved", at: clock() });
    setDone(
      auto
        ? "Запись опубликована в каноне."
        : "Заявка отправлена на рассмотрение.",
    );
    startTransition(() => {
      router.replace(`${path}?id=${result.id}&saved=1`);
      router.refresh();
    });
  }

  /** «Повторить» после ошибки: сеть, права или проверка полей. */
  function retry() {
    if (sending) return;
    blockedRef.current = false;
    setDone("");
    if (retryActionRef.current === "send") {
      void sendNow();
      return;
    }
    setPhase({ kind: "working" });
    void flushRef.current();
  }

  /** «Отказаться от изменений»: вернуться к последнему сохранённому состоянию. */
  function discardChanges() {
    clearTimer();
    blockedRef.current = false;
    retryActionRef.current = "save";
    const snap = savedRef.current;
    const values = cloneValues(snap.values);
    valuesRef.current = values;
    previewRef.current = snap.preview;
    imageTouchedRef.current = false;
    revRef.current += 1;
    ackedRef.current = revRef.current;
    setValues(values);
    setPreview(snap.preview);
    setEditorEpoch((n) => n + 1);
    setImageTouched(false);
    setShowDiff(false);
    setDone("");
    setPhase({ kind: "idle" });
  }

  /** Конфликт · «Повторить с моим текстом»: штамп берём из новой версии, текст — свой. */
  function retryOverNew() {
    if (phase.kind !== "conflict") return;
    const nextMeta = { ...metaRef.current, stamp: phase.conflict.stamp };
    metaRef.current = nextMeta;
    setMeta(nextMeta);
    blockedRef.current = false;
    retryActionRef.current = "save";
    setShowDiff(false);
    revRef.current += 1;
    setPhase({ kind: "working" });
    void flushRef.current();
  }

  /** Конфликт · «Взять новую версию»: явный отказ от своих правок. */
  function adoptNew() {
    if (phase.kind !== "conflict") return;
    const cv = phase.conflict.values;
    const nextValues: Values = {
      name: cv.name,
      type: entityTypes.some((t) => t.value === cv.type) ? cv.type : "event",
      visibility: Object.hasOwn(visibilityLabels, cv.visibility)
        ? cv.visibility
        : "gm",
      summary: cv.summary,
      body: cv.body,
      gameDate: cv.gameDate ?? "",
      scope: ["world", "crossworld", "multiverse"].includes(cv.scope)
        ? cv.scope
        : "world",
      affectedWorlds: [...cv.affectedWorlds],
      tags: cv.tags,
      related: cv.related.map((row) => ({ ...row })),
      code: cv.code ?? "",
      image: cv.picture?.id ?? null,
      alt: cv.picture?.alt ?? "",
    };
    valuesRef.current = nextValues;
    previewRef.current = cv.picture;
    imageTouchedRef.current = false;
    const nextMeta = { ...metaRef.current, stamp: phase.conflict.stamp };
    metaRef.current = nextMeta;
    revRef.current += 1;
    ackedRef.current = revRef.current;
    savedRef.current = {
      values: cloneValues(nextValues),
      preview: cv.picture,
    };
    setValues(nextValues);
    setPreview(cv.picture);
    setEditorEpoch((n) => n + 1);
    setImageTouched(false);
    setMeta(nextMeta);
    setShowDiff(false);
    blockedRef.current = false;
    setDone("");
    setPhase({ kind: "saved", at: clock() });
  }

  /** Переключение размера — только класс на той же форме: ID, значения, изображение и связи остаются. */
  function toggleSize(event: React.MouseEvent<HTMLButtonElement>) {
    const keyboard = event.detail === 0;
    if (keyboard && document.activeElement === toggleRef.current) {
      pendingFocusRef.current = null;
    } else {
      const active = document.activeElement as HTMLElement | null;
      const field =
        active && formRef.current?.contains(active) && active !== toggleRef.current &&
        (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.tagName === "SELECT")
          ? active
          : lastFieldRef.current;
      if (field && formRef.current?.contains(field)) {
        let selection: [number, number] | null = null;
        if (field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement) {
          try {
            if (!["checkbox", "file", "date"].includes(field.type)) {
              const start = field.selectionStart;
              const end = field.selectionEnd;
              if (start !== null && end !== null) selection = [start, end];
            }
          } catch {
            selection = null;
          }
        }
        pendingFocusRef.current = { el: field, selection };
      } else {
        pendingFocusRef.current = null;
      }
    }
    setExpanded((prev) => !prev);
  }

  useEffect(() => {
    const target = pendingFocusRef.current;
    if (!target) return;
    pendingFocusRef.current = null;
    if (!target.el.isConnected) return;
    target.el.focus({ preventScroll: true });
    if (
      target.selection &&
      (target.el instanceof HTMLTextAreaElement || target.el instanceof HTMLInputElement)
    ) {
      try {
        target.el.setSelectionRange(target.selection[0], target.selection[1]);
      } catch {
        // у некоторых типов полей выделение не выставляется
      }
    }
  }, [expanded]);

  // Большой редактор — на весь экран; фон страницы не прокручивается.
  useEffect(() => {
    if (!expanded) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [expanded]);

  // Уход со страницы с несохранённым вводом: браузер спрашивает «остаться или уйти».
  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!isDirty()) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Переход по ссылке с несохранённым вводом: остаться, повторить или явно отказаться.
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target as Element | null;
      const link = target?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!link) return;
      if (link.target && link.target !== "_self") return;
      if (link.hasAttribute("download")) return;
      const href = link.getAttribute("href") ?? "";
      if (!href || href.startsWith("#")) return;
      if (/^(mailto|tel):/i.test(href)) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (
        url.pathname === window.location.pathname &&
        url.search === window.location.search
      )
        return;
      if (!isDirty()) return;
      event.preventDefault();
      event.stopPropagation();
      setLeaveHref(url.pathname + url.search + url.hash);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Сеть вернулась — пробуем сохранить несохранённое.
  useEffect(() => {
    const onOnline = () => {
      if (!blockedRef.current && isDirty()) void flushRef.current();
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (leaveHref) stayRef.current?.focus();
  }, [leaveHref]);

  useEffect(() => () => clearTimer(), []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <form
        ref={formRef}
        className={`${s.form} ${expanded ? s.formBig : ""}`}
        onFocusCapture={(event) => {
          const t = event.target as HTMLElement;
          if (
            t &&
            (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT")
          )
            lastFieldRef.current = t;
        }}
        onSubmit={(event) => {
          event.preventDefault();
          void saveDraft();
        }}
      >
        <div className={s.editorBar}>
          <button
            ref={toggleRef}
            type="button"
            className={s.size}
            aria-pressed={expanded}
            onClick={toggleSize}
          >
            {expanded ? "Свернуть в панель" : "Во весь экран"}
          </button>

          <div className={s.saveBox} aria-live="polite">
            {phase.kind === "working" && (
              <span role="status" className={s.saveOk}>
                Сохраняем…
              </span>
            )}
            {phase.kind === "saved" && (
              <span role="status" className={s.saveOk}>
                Сохранено{phase.at ? ` в ${phase.at}` : ""}
              </span>
            )}
            {phase.kind === "failed" && (
              <div className={s.saveFail}>
                <span role="alert">
                  {phase.blocked ? "Сохранить нельзя" : "Не удалось сохранить — повторить"}
                </span>
                <span className={s.saveNote}>{phase.message}</span>
                <span className={s.saveActions}>
                  <button type="button" className={s.secondary} onClick={retry}>
                    Повторить
                  </button>
                  {phase.blocked && (
                    <button
                      type="button"
                      className={s.secondary}
                      onClick={discardChanges}
                    >
                      Отказаться от изменений
                    </button>
                  )}
                </span>
              </div>
            )}
            {phase.kind === "conflict" && (
              <div className={s.saveFail}>
                <span className={s.saveLine}>
                  <span role="alert">Есть новая версия —</span>{" "}
                  <button
                    type="button"
                    className={s.linkBtn}
                    aria-expanded={showDiff}
                    onClick={() => setShowDiff(true)}
                  >
                    сравнить
                  </button>
                </span>
                <span className={s.saveNote}>{phase.message}</span>
              </div>
            )}
          </div>
        </div>

        {showDiff && phase.kind === "conflict" && (
          <ConflictView
            conflict={phase.conflict}
            mine={values}
            choices={choices}
            worlds={worlds}
            canCode={canCode}
            onRetry={retryOverNew}
            onAdopt={adoptNew}
            onHide={() => setShowDiff(false)}
          />
        )}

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
        {!proposalFor && (
          <>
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
                      apply({
                        ...valuesRef.current,
                        affectedWorlds: event.target.checked
                          ? [...valuesRef.current.affectedWorlds, item.id]
                          : valuesRef.current.affectedWorlds.filter((id) => id !== item.id),
                      });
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
          </>
        )}
        <div className={s.textField}>
          <span id={bodyLabelId} className={s.legend}>
            Основной текст
          </span>
          <RichEditor
            key={editorEpoch}
            initialBody={values.body}
            onChange={changeBody}
            disabled={locked}
            labelledBy={bodyLabelId}
          />
        </div>

        {notes.gm && (
          <div className={s.textField}>
            <span id={gmLabelId} className={s.legend}>
              Мастерская
            </span>
            <RichEditor
              key={`gm:${editorEpoch}`}
              initialBody={values.gmNotes ?? ""}
              onChange={(next) => changeNote("gmNotes", next)}
              disabled={locked}
              labelledBy={gmLabelId}
            />
            <p className={s.hint}>
              Видна только команде мира, Администратору и Хранителю. Правка Мастера
              уходит в предложение, Куратора — применяется сразу.
            </p>
          </div>
        )}
        {notes.secret && (
          <div className={s.textField}>
            <span id={secretLabelId} className={s.legend}>
              Секретная
            </span>
            <RichEditor
              key={`secret:${editorEpoch}`}
              initialBody={values.curatorNotes ?? ""}
              onChange={(next) => changeNote("curatorNotes", next)}
              disabled={locked}
              labelledBy={secretLabelId}
            />
            <p className={s.hint}>
              Видна только Куратору мира, Администратору и Хранителю. Правка
              применяется сразу, без предложения и очереди.
            </p>
          </div>
        )}
        {notes.owner && (
          <div className={s.textField}>
            <span id={ownerLabelId} className={s.legend}>
              Тайна
            </span>
            <RichEditor
              key={`owner:${editorEpoch}`}
              initialBody={values.ownerNotes ?? ""}
              onChange={(next) => changeNote("ownerNotes", next)}
              disabled={locked}
              labelledBy={ownerLabelId}
            />
            <p className={s.hint}>Видна только Хранителю. Сохраняется сразу.</p>
          </div>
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
                    // Правка подписи тоже сохраняется автосохранением: изображение считаем тронутым.
                    apply({ ...valuesRef.current, alt: event.target.value }, true);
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
          {pictureError && (
            <p role="alert" className={s.saveNote}>
              {pictureError}
            </p>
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
        {done && <p role="status">{done}</p>}
        <div className={s.formActions}>
          <button
            type="button"
            disabled={locked || blockedNow}
            onClick={() => void saveDraft()}
          >
            {sending ? "Отправка…" : "Сохранить черновик"}
          </button>
          <button
            type="button"
            disabled={locked || blockedNow}
            onClick={() => void sendNow()}
          >
            {sending
              ? "Отправляем…"
              : auto
                ? "Опубликовать в каноне"
                : "Отправить на рассмотрение"}
          </button>
        </div>
        {meta.id ? <DeleteButton id={meta.id} where="form" /> : null}
      </form>

      {leaveHref && (
        <div className={s.leaveShade}>
          <div
            className={s.leave}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
          >
            <h3 id={titleId}>Есть несохранённые изменения</h3>
            <p>Уйти со страницы, не сохранив ввод?</p>
            <div className={s.leaveActions}>
              <button
                ref={stayRef}
                type="button"
                className={s.secondary}
                onClick={() => setLeaveHref(null)}
              >
                Остаться
              </button>
              <button
                type="button"
                className={s.secondary}
                onClick={async () => {
                  await flushRef.current();
                  if (!isDirty()) {
                    const href = leaveHref;
                    setLeaveHref(null);
                    window.location.assign(href);
                  } else {
                    setLeaveHref(null);
                  }
                }}
              >
                Повторить сохранение
              </button>
              <button
                type="button"
                className={s.secondary}
                onClick={() => {
                  ackedRef.current = revRef.current;
                  imageTouchedRef.current = false;
                  const href = leaveHref;
                  setLeaveHref(null);
                  window.location.assign(href);
                }}
              >
                Уйти без сохранения
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
