import { notFound, redirect } from "next/navigation";
import { atLeast } from "@/access";
import {
  applicationState,
  applicationStateLabels,
  changeIds,
} from "@/lib/applications";
import { CABINET } from "@/lib/cabinet";
import { mediaUrl } from "@/lib/media";
import { richJson } from "@/lib/richDoc";
import { session } from "../../../session";
import { canonChoices, worldsFor } from "../materials/model";
import { loadTarget } from "./actions";
import { CreateForm, type ChangeStart } from "./CreateForm";
import { Chips, Crumbs, PageHead } from "../../_ui/parts";
import c from "../../cabinet.module.css";
import s from "../workspace.module.css";
// Единая форма заявки живёт по стилям рабочего редактора записей (desk.module.css):
// правила формы там привязаны к классу .main — тот же контейнер, что у редактора.
import desk from "../materials/desk.module.css";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Новая заявка · Маяк Междумирье",
  robots: { index: false },
};

const refId = (value: unknown): number =>
  typeof value === "object" && value
    ? Number((value as { id?: unknown }).id ?? 0)
    : Number(value);

/** Запись (сущность) → поля формы. */
function entityValues(entity: any, picture: { id: number; url: string; alt: string } | null) {
  return {
    name: String(entity.name ?? ""),
    type: String(entity.type ?? "event"),
    visibility: String(entity.visibility ?? "gm"),
    summary: String(entity.summary ?? ""),
    body: richJson(entity.body),
    gameDate: entity.gameDate ? String(entity.gameDate).slice(0, 10) : "",
    scope: String(
      entity.scope ?? (entity.affectsWorlds ? "crossworld" : "world"),
    ),
    affectedWorlds: Array.isArray(entity.affectedWorlds)
      ? entity.affectedWorlds
          .map(refId)
          .filter((id: number) => Number.isSafeInteger(id) && id > 0)
      : [],
    tags: (entity.tags ?? []).map((t: any) => String(t?.tag ?? "")).join(", "),
    code: String(entity.code ?? ""),
    related: Array.isArray(entity.related)
      ? entity.related
          .map((row: any) => ({
            entity: refId(row?.entity),
            label: String(row?.label ?? ""),
          }))
          .filter((row: any) => Number.isSafeInteger(row.entity) && row.entity > 0)
      : [],
    image: picture ? picture.id : null,
    alt: picture?.alt ?? "",
  };
}

export default async function CreatePage({
  searchParams,
}: {
  searchParams: Promise<{ world?: string; app?: string; edit?: string }>;
}) {
  const q = await searchParams;
  const { payload, user } = await session();
  if (!user) redirect("/login?next=/workspace/create");
  if (!atLeast(user, "gm")) notFound();

  const worlds = await worldsFor(payload, user);

  const appId = /^[1-9]\d{0,6}$/.test(String(q.app ?? "")) ? Number(q.app) : 0;
  let app: any = null;
  if (appId) {
    app = await payload
      .findByID({
        collection: "applications",
        id: appId,
        user,
        overrideAccess: false,
        draft: false,
        depth: 0,
        disableErrors: true,
      })
      .catch(() => null);
    if (!app) notFound();
    if (refId(app.author) !== Number(user.id)) notFound();
  }

  const worldId = app
    ? refId(app.world)
    : (worlds.find((w) => String(w.id) === q.world)?.id ??
      (worlds.length === 1 ? worlds[0].id : 0));
  const world = worlds.find((w) => w.id === worldId) ?? null;

  // «Предложить изменение» из энциклопедии: сразу карточка правки выбранной записи.
  const editId =
    !app && /^[1-9]\d{0,6}$/.test(String(q.edit ?? "")) ? Number(q.edit) : 0;

  const head = (
    <>
      <Crumbs />
      <PageHead
        title={app ? "Заявка" : "Новая заявка"}
        lead={
          world
            ? `Мир «${world.name}». В одной заявке можно создать новые записи и предложить правки в записи канона — сколько угодно.`
            : "Выберите мир, для которого создаёте заявку."
        }
      />
    </>
  );

  if (!worlds.length) {
    return (
      <main className={s.main}>
        {head}
        <section className={s.panel}>
          <h2>Пока нет миров, где вы ведёте игры</h2>
          <p>
            Заявки создают Мастер, Куратор и выше. Попросите Куратора мира
            назначить вас Мастером — после этого здесь появятся ваши миры.
          </p>
        </section>
      </main>
    );
  }

  if (!world) {
    return (
      <main className={s.main}>
        {head}
        <section className={s.panel}>
          <h2>Выберите мир</h2>
          <p>
            {worlds.map((w) => (
              <span key={w.id}>
                <a href={`${CABINET.create}?world=${w.id}`}>{w.name} →</a>{" "}
                <small>· {w.job}</small>
                <br />
              </span>
            ))}
          </p>
        </section>
      </main>
    );
  }

  // Изменения существующей заявки: записи-черновики в порядке changes.
  const ids = app ? changeIds(app.changes) : [];
  const docs = ids.length
    ? (
        await payload.find({
          collection: "entities",
          user,
          overrideAccess: false,
          draft: true,
          depth: 0,
          pagination: false,
          limit: 0,
          where: { id: { in: ids } },
        })
      ).docs
    : [];
  const docById = new Map<number, any>(docs.map((d: any) => [Number(d.id), d]));

  const imageIds = [
    ...new Set(
      docs
        .map((d: any) => (d.image ? refId(d.image) : 0))
        .filter((id: number) => id > 0),
    ),
  ];
  const mediaDocs = imageIds.length
    ? (
        await payload.find({
          collection: "media",
          user,
          overrideAccess: false,
          draft: false,
          depth: 0,
          pagination: false,
          limit: 0,
          where: { id: { in: imageIds } },
        })
      ).docs
    : [];
  const pictureById = new Map<number, { id: number; url: string; alt: string }>(
    mediaDocs.map((m: any) => [
      Number(m.id),
      { id: Number(m.id), url: mediaUrl(m) ?? "", alt: String(m.alt ?? "") },
    ]),
  );

  const proposalIds = [
    ...new Set(
      docs
        .map((d: any) => (d.proposalFor ? refId(d.proposalFor) : 0))
        .filter((id: number) => id > 0),
    ),
  ];
  const proposalTargets = proposalIds.length
    ? (
        await payload.find({
          collection: "entities",
          overrideAccess: true,
          draft: false,
          depth: 0,
          pagination: false,
          limit: 0,
          where: { id: { in: proposalIds } },
          select: { name: true },
        })
      ).docs
    : [];
  const targetNameById = new Map<number, string>(
    proposalTargets.map((t: any) => [Number(t.id), String(t.name ?? "")]),
  );

  const initialChanges: ChangeStart[] = [];
  for (const id of ids) {
    const doc = docById.get(id);
    if (!doc) continue;
    const targetId = doc.proposalFor ? refId(doc.proposalFor) : 0;
    const imageId = doc.image ? refId(doc.image) : 0;
    const picture = imageId ? (pictureById.get(imageId) ?? null) : null;
    initialChanges.push({
      entityId: Number(doc.id),
      stamp: String(doc.updatedAt ?? ""),
      kind: targetId ? "edit" : "new",
      targetId,
      targetName: targetId ? (targetNameById.get(targetId) ?? "") : "",
      values: entityValues(doc, picture),
      picture,
    });
  }

  if (editId) {
    const loaded = await loadTarget({ targetId: editId, world: world.id });
    if (loaded.values && !loaded.error) {
      initialChanges.unshift({
        entityId: 0,
        stamp: "",
        kind: "edit",
        targetId: editId,
        targetName: loaded.name ?? "",
        values: loaded.values,
        picture: loaded.picture ?? null,
      });
    }
  }

  // Записи канона этого мира для правки (выбор в форме).
  const targets = (
    await payload.find({
      collection: "entities",
      user,
      overrideAccess: false,
      draft: false,
      depth: 0,
      pagination: false,
      limit: 200,
      sort: "name",
      where: {
        and: [
          { world: { equals: world.id } },
          { stage: { equals: "canon" } },
          { _status: { equals: "published" } },
          { proposalFor: { equals: null } },
          { visibility: { not_equals: "owner" } },
        ],
      },
      select: { name: true, type: true },
    })
  ).docs.map((d: any) => ({
    id: Number(d.id),
    name: String(d.name ?? ""),
    type: String(d.type ?? "event"),
  }));

  const choices = await canonChoices(payload, user, world.id, 0);
  const scopeWorlds = (
    await payload.find({
      collection: "worlds",
      overrideAccess: true,
      draft: false,
      depth: 0,
      pagination: false,
      limit: 0,
      sort: "name",
      where: { _status: { equals: "published" } },
      select: { name: true },
    })
  ).docs.map((w: any) => ({ id: Number(w.id), name: String(w.name ?? "") }));

  const state = app ? applicationState(app) : "draft";
  const readOnly =
    state === "waiting" || state === "approved" || state === "canon";
  const stateLabel = app ? applicationStateLabels[state] : "Черновик";

  let revisionNote = "";
  if (state === "revision") {
    const log: any[] = Array.isArray(app.reviewLog) ? app.reviewLog : [];
    const last = [...log]
      .reverse()
      .find((row: any) => row?.action === "Возврат на доработку");
    revisionNote = String(last?.note ?? "");
  }

  const worldChips =
    !app && worlds.length > 1 ? (
      <Chips
        label="Мир заявки"
        items={worlds.map((w) => ({
          href: `${CABINET.create}?world=${w.id}`,
          label: w.name,
          current: w.id === world.id,
        }))}
      />
    ) : null;

  return (
    <main className={desk.main}>
      {head}
      {worldChips}
      <CreateForm
        key={String(world.id)}
        world={world.id}
        worldName={world.name}
        appId={app ? Number(app.id) : 0}
        title={String(app?.title ?? "")}
        note={String(app?.note ?? "")}
        changes={initialChanges}
        targets={targets}
        choices={choices}
        scopeWorlds={scopeWorlds}
        owner={user.role === "lorekeeper"}
        isEditor={atLeast(user, "curator")}
        canMultiverse={atLeast(user, "admin")}
        readOnly={readOnly}
        stateLabel={stateLabel}
        revisionNote={revisionNote}
      />
      {!app && worlds.length > 1 && (
        <p>
          <a href={CABINET.materials}>Мои заявки →</a>
        </p>
      )}
    </main>
  );
}
