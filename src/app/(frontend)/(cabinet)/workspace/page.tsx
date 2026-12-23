import { redirect } from "next/navigation";
import { session } from "../../session";
import { atLeast } from "@/access";
import { CABINET, decisionsHref, teamHref } from "@/lib/cabinet";
import { pendingApprovals, queueCounts } from "@/lib/cabinetCounts";
import { duty, includesUser } from "./team";
import { state } from "./materials/model";
import { Crumbs, PageHead } from "../_ui/parts";
import c from "../cabinet.module.css";
import s from "./workspace.module.css";

export const metadata = {
  title: "Рабочий стол · Маяк Междумирья",
  robots: { index: false },
};

const STATE_LABEL: Record<string, string> = {
  draft: "Черновик",
  waiting: "На рассмотрении",
  revision: "На доработке",
  approved: "Одобрено",
  canon: "Канон",
};

const idOf = (value: unknown): number => {
  const id = Number(
    typeof value === "object" && value ? (value as { id?: unknown }).id : value,
  );
  return Number.isSafeInteger(id) && id > 0 ? id : 0;
};

const shortDate = (value: unknown) => {
  const date = new Date(String(value ?? ""));
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString("ru-RU", {
        timeZone: "UTC",
        day: "numeric",
        month: "short",
      });
};

export default async function Workspace({
  searchParams,
}: {
  searchParams: Promise<{ team?: string; scope?: string }>;
}) {
  const { payload, user } = await session();
  if (!user) redirect("/login?next=/workspace");
  const { team, scope } = await searchParams;
  const admin = atLeast(user, "admin");
  const gm = atLeast(user, "gm");
  const curator = atLeast(user, "curator");

  // Миры: только назначения и миры с допуском, без полного состава команд.
  const worldsRes = await payload
    .find({
      collection: "worlds",
      depth: 0,
      overrideAccess: true,
      draft: false,
      pagination: false,
      limit: 0,
      sort: "name",
      where: { _status: { equals: "published" } },
      select: {
        name: true,
        slug: true,
        genre: true,
        system: true,
        curators: true,
        masters: true,
        closedAccess: true,
      },
    })
    .catch(() => null);
  const accessible = (worldsRes?.docs ?? [])
    .map((w: any) => ({ ...w, job: duty(user, w) }))
    .filter((w: any) => w.job || includesUser(w.closedAccess, user.id));

  // Прежние ссылки: /workspace?team=ID — команда мира, /workspace?scope=… — список миров.
  if (typeof team === "string") {
    const asked = accessible.find(
      (w: any) => String(w.id) === team && (admin || w.job === "Куратор"),
    );
    if (asked?.slug) redirect(teamHref(asked.slug));
  }
  if (typeof scope === "string" && scope)
    redirect(`${CABINET.worlds}?scope=${encodeURIComponent(scope)}`);

  const worldById = new Map<number, any>(
    accessible.map((w: any) => [Number(w.id), w]),
  );
  const worldName = (ref: unknown) => {
    const id = idOf(ref);
    return (id && worldById.get(id)?.name) || "Мир недоступен";
  };
  const jobWorlds = accessible.filter((w: any) => w.job);
  const curateIds = (
    admin ? accessible : accessible.filter((w: any) => w.job === "Куратор")
  ).map((w: any) => Number(w.id));

  // Мои материалы: один запрос без тел записей; причина возврата — отдельно.
  let ownFailed = false;
  let ownDocs: any[] = [];
  if (gm) {
    const ownRes = await payload
      .find({
        collection: "entities",
        user,
        overrideAccess: false,
        draft: true,
        depth: 0,
        pagination: false,
        limit: 0,
        sort: "-updatedAt",
        where: { author: { equals: user.id } },
        select: {
          name: true,
          world: true,
          stage: true,
          _status: true,
          needsChanges: true,
          updatedAt: true,
        },
      })
      .catch(() => null);
    if (ownRes) ownDocs = ownRes.docs as any[];
    else ownFailed = true;
  }
  const recent = ownDocs.slice(0, 5);
  const resume =
    ownDocs.find(
      (e: any) => e.needsChanges === true || e._status === "draft",
    ) ?? null;
  const drafts = ownDocs.filter(
    (e: any) => !e.needsChanges && e._status === "draft",
  ).length;
  const revisions = ownDocs.filter((e: any) => e.needsChanges === true).length;
  let resumeReason = "";
  if (resume?.needsChanges) {
    const detail = await payload
      .findByID({
        collection: "entities",
        id: resume.id,
        user,
        overrideAccess: false,
        draft: false,
        depth: 0,
        select: { reviewLog: true },
      })
      .catch(() => null);
    const log: any[] = Array.isArray(detail?.reviewLog) ? detail.reviewLog : [];
    const last = [...log]
      .reverse()
      .find((row: any) => row?.action === "Возврат на доработку");
    resumeReason = String(last?.note ?? "");
  }

  // Полученные открытия: только счётчик, список — на своей странице.
  const receivedRes = await payload
    .find({
      collection: "grants",
      user,
      overrideAccess: false,
      draft: false,
      depth: 0,
      pagination: false,
      limit: 0,
      where: {
        and: [
          { user: { equals: user.id } },
          { revoked: { not_equals: true } },
        ],
      },
      select: { revoked: true },
    })
    .catch(() => null);
  const receivedCount = receivedRes ? receivedRes.totalDocs : null;

  // Задачи куратора: очередь (пакет один раз) и согласования.
  let tasks: { single: number; bundles: number; approvals: number } | null =
    null;
  const hasTaskSource = curator && (worldsRes === null || curateIds.length > 0);
  if (curator && worldsRes && curateIds.length) {
    try {
      const [queue, approvals] = await Promise.all([
        queueCounts(payload, user, curateIds),
        pendingApprovals(payload, user, curateIds),
      ]);
      tasks = {
        single: queue.single,
        bundles: queue.bundles,
        approvals,
      };
    } catch {
      tasks = null;
    }
  }

  const quickHref =
    jobWorlds.length === 1
      ? `${CABINET.quick}?world=${jobWorlds[0].id}`
      : CABINET.quick;
  const newHref = `${CABINET.materials}?new=${
    jobWorlds.length === 1 ? jobWorlds[0].id : "choose"
  }`;
  // TABLE-01 (v0.6.7): «Стол мастера» — тот же выбор мира, что у «Итогов игры».
  const tableHref =
    jobWorlds.length === 1
      ? `${CABINET.table}?world=${jobWorlds[0].id}`
      : CABINET.table;

  const lead = gm
    ? jobWorlds.length
      ? "Продолжите начатое, посмотрите очередь и подведите итоги игры."
      : "Доступных для работы миров пока нет: здесь появятся назначения, черновики и задачи."
    : receivedCount
      ? "Ваши открытия и миры, к которым вы получили доступ."
      : "Здесь появятся ваши миры и открытия.";

  const actions =
    gm && jobWorlds.length > 0 ? (
      <>
        <a className={c.btn} href={quickHref}>
          ⚡ Итоги игры
        </a>
        <a className={c.btnGhost} href={tableHref}>
          Стол мастера
        </a>
        <a className={c.btnGhost} href={newHref}>
          ＋ Создать запись
        </a>
      </>
    ) : !gm && receivedCount ? (
      <a className={c.btn} href={CABINET.received}>
        Мои открытия
      </a>
    ) : undefined;

  const taskTotal = tasks
    ? tasks.single + tasks.bundles + tasks.approvals
    : 0;

  return (
    <main className={s.main}>
      <Crumbs items={[{ label: "Рабочий стол" }]} />
      <PageHead title="Рабочий стол" lead={lead} actions={actions} />

      {worldsRes === null && (
        <p className={s.fail} role="alert">
          Не удалось загрузить назначения и миры. Остальные блоки ниже — по
          доступным данным. Обновите страницу.
        </p>
      )}

      {hasTaskSource && (
        <section className={s.panel} aria-labelledby="tasks-title">
          <h2 id="tasks-title">Ждут вашего решения</h2>
          {tasks === null ? (
            <p className={s.fail} role="alert">
              Не удалось загрузить очередь заявок и согласования. Это не пустая
              очередь — обновите страницу.
            </p>
          ) : taskTotal === 0 ? (
            <p>Все заявки рассмотрены.</p>
          ) : (
            <div className={s.counters}>
              {tasks.single > 0 && (
                <a href={decisionsHref(null, "single")}>
                  Заявки по одной <b>{tasks.single}</b>
                </a>
              )}
              {tasks.bundles > 0 && (
                <a href={decisionsHref(null, "bundles")}>
                  Пакеты заявок <b>{tasks.bundles}</b>
                </a>
              )}
              {tasks.approvals > 0 && (
                <a href={decisionsHref(null, "approvals")}>
                  Согласования <b>{tasks.approvals}</b>
                </a>
              )}
            </div>
          )}
        </section>
      )}

      {gm && ownFailed && (
        <p className={s.fail} role="alert">
          Не удалось загрузить ваши материалы. Это не значит, что их нет —
          обновите страницу.
        </p>
      )}

      {gm && resume && (
        <section className={s.panel} aria-labelledby="resume-title">
          <h2 id="resume-title">Продолжить работу</h2>
          <p>
            <span className={s.badge}>{STATE_LABEL[state(resume)]}</span>{" "}
            <a href={`${CABINET.materials}?id=${resume.id}`}>{resume.name}</a>{" "}
            <small>
              {worldName(resume.world)}
              {resume.updatedAt ? ` · изменено ${shortDate(resume.updatedAt)}` : ""}
            </small>
          </p>
          {resume.needsChanges && resumeReason && (
            <p className={s.flag}>Причина возврата: {resumeReason}</p>
          )}
          <div className={s.links}>
            {drafts > 0 && (
              <a href={`${CABINET.materials}?tab=draft`}>
                Черновики: {drafts}
              </a>
            )}
            {revisions > 0 && (
              <a href={`${CABINET.materials}?tab=revision`}>
                На доработке: {revisions}
              </a>
            )}
          </div>
        </section>
      )}

      {gm && recent.length > 0 && (
        <section className={s.panel} aria-labelledby="recent-title">
          <h2 id="recent-title">Недавно изменённые</h2>
          <ul className={s.queue}>
            {recent.map((e: any) => (
              <li key={e.id}>
                <div className={s.line}>
                  <a href={`${CABINET.materials}?id=${e.id}`}>{e.name}</a>
                  <small>
                    {worldName(e.world)} · {STATE_LABEL[state(e)]}
                    {e.updatedAt ? ` · ${shortDate(e.updatedAt)}` : ""}
                  </small>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {receivedRes === null ? (
        <p className={s.fail} role="alert">
          Не удалось загрузить полученные открытия. Обновите страницу.
        </p>
      ) : receivedCount ? (
        <section className={s.panel} aria-labelledby="openings-title">
          <h2 id="openings-title">Мои открытия</h2>
          <p>
            Получено открытий: {receivedCount}. Они открывают доступ к
            указанным материалам и закрытым фрагментам.
          </p>
          <div className={s.links}>
            <a href={CABINET.received}>Открыть полученные открытия</a>
          </div>
        </section>
      ) : null}

      {worldsRes !== null &&
        (accessible.length === 0 ? (
          <section className={s.panel} aria-labelledby="empty-title">
            <h2 id="empty-title">
              {gm ? "Пока нет назначений" : "Пока нет доступных миров"}
            </h2>
            <p>
              {gm
                ? "Чтобы вести игру, попросите Куратора мира или Администратора назначить вас Мастером. Открытые статьи можно читать в каталоге."
                : "Миры, где вам выдали допуск, появятся здесь. Открытые статьи можно читать в каталоге."}
            </p>
            <div className={s.links}>
              <a href={CABINET.catalog}>Каталог миров</a>
            </div>
          </section>
        ) : jobWorlds.length === 0 ? (
          <section className={s.panel} aria-labelledby="worlds-title">
            <h2 id="worlds-title">Мои миры</h2>
            <ul className={s.queue}>
              {accessible.map((w: any) => (
                <li key={w.id}>
                  <div className={s.line}>
                    <a href={`/worlds/${encodeURIComponent(w.slug)}`}>
                      {w.name}
                    </a>
                    <small>
                      {[w.genre, w.system].filter(Boolean).join(" · ") ||
                        "Доступ по открытию"}
                    </small>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ) : (
          <section className={s.panel} aria-labelledby="worlds-title">
            <h2 id="worlds-title">Мои миры</h2>
            <p>
              Доступно миров: {accessible.length}. Там команды, заявки и
              материалы каждого мира.
            </p>
            <div className={s.links}>
              <a href={CABINET.worlds}>Открыть мои миры</a>
            </div>
          </section>
        ))}
    </main>
  );
}
