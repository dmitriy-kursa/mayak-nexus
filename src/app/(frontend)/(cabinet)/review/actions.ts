"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { atLeast } from "@/access";
import { decideApplication, leaveBundle } from "@/lib/applications";
import { cleanupProposal } from "@/lib/proposals";
import {
  approvesDirectly,
  clearApprovals,
  entityScope,
  openApprovals,
  targetWorldIds,
} from "@/lib/approvals";
import { session } from "../../session";

function returnPath(value: FormDataEntryValue | null) {
  const path = typeof value === "string" ? value : "";
  return /^\/(review|workspace\/curator)(\?[^\s#]*)?$/.test(path)
    ? path
    : "/review";
}

function withParam(path: string, key: string, value: string) {
  const [target, search = ""] = path.split("?");
  const params = new URLSearchParams(search);
  params.delete("done");
  params.delete("error");
  params.set(key, value);
  return `${target}?${params}`;
}

const numId = (value: unknown): number => {
  const id = Number(
    typeof value === "object" && value ? (value as { id?: unknown }).id : value,
  );
  return Number.isSafeInteger(id) ? id : 0;
};

/** Обновить страницы, где видно решение по заявке. */
function refresh() {
  revalidatePath("/review");
  revalidatePath("/workspace/curator");
  revalidatePath("/workspace/applications");
  revalidatePath("/workspace/approvals");
  revalidatePath("/worlds");
}

export async function decide(formData: FormData) {
  const bundleId = Number(formData.get("application") ?? 0);
  const id = Number(formData.get("id") ?? 0);
  const revision = formData.get("intent") === "return";
  const reason = String(formData.get("reason") ?? "").trim();
  const stamp = String(formData.get("stamp") ?? "");
  // REV-01: сверка устаревшего предложения с текущей версией канона. Приходит только из
  // формы карточки, где Куратор поставил галочку «Сверить с текущей версией канона».
  const reconcile =
    formData.get("reconcileConfirm") === "1"
      ? String(formData.get("reconcile") ?? "")
      : "";
  const back = returnPath(formData.get("back"));
  const { payload, user } = await session();

  if (!user) redirect("/login?next=/review");
  if (!atLeast(user, "curator")) redirect(withParam(back, "error", "rights"));
  if (revision && (!reason || reason.length > 2000))
    redirect(withParam(back, "error", "invalid"));

  // Пакет заявок: решение принимается сразу по всем его оставшимся заявкам,
  // после чего пакет расформировывается.
  if (Number.isSafeInteger(bundleId) && bundleId > 0) {
    let outcome: "ok" | "invalid" | "denied" = "denied";
    try {
      outcome = await decideApplication(payload, user, bundleId, revision, reason);
    } catch {
      outcome = "denied";
    }
    refresh();
    redirect(
      outcome === "ok"
        ? withParam(back, "done", revision ? "bundle-returned" : "bundle-canon")
        : withParam(back, "error", outcome === "invalid" ? "invalid" : "denied"),
    );
  }

  if (!Number.isSafeInteger(id) || id <= 0 || !stamp)
    redirect(withParam(back, "error", "invalid"));
  // v0.6.18 — заявку можно решить и внутри пакета: она выйдет из пакета
  // (в канон или автору на доработку), остальные останутся в пакете.

  const entity: any = await payload
    .findByID({
      collection: "entities",
      id,
      overrideAccess: true,
      draft: false,
      depth: 0,
    })
    .catch(() => null);
  if (!entity) redirect(withParam(back, "error", "denied"));

  // v0.6.0 — межмировые и мультивселенские записи идут своим порядком:
  // одобрение Куратора домашнего мира → согласование затронутых миров →
  // утверждение Администратора или Хранителя (мультивселенские — только
  // Хранителя). Ветку считаем по состоянию до решения.
  const scope = entityScope(entity);
  const cross = scope !== "world";
  // v0.6.2 — Администратор и Хранитель (мультивселенскую запись — только Хранитель)
  // одобряют и канонизируют запись сразу, без согласования затронутых миров.
  const direct = cross && approvesDirectly(scope, user);
  const firstApproval = !revision && cross && !direct && entity.stage !== "approved";
  const finalApproval = !revision && cross && (direct || entity.stage === "approved");

  // Межмировой записи без затронутых миров согласование не открыть.
  if (
    firstApproval &&
    scope === "crossworld" &&
    !targetWorldIds(entity).length
  )
    redirect(withParam(back, "error", "targets"));

  let saved = true;
  let failure: any = null;
  try {
    // overrideAccess: false — решение принимает сам Payload по правам
    // куратора мира; порядок масштабов и согласования проверяет хук записи.
    await payload.update({
      collection: "entities",
      id,
      user,
      overrideAccess: false,
      draft: false,
      overrideLock: false,
      context: {
        queueStamp: stamp,
        revision,
        reason,
        ...(reconcile ? { proposalReconcile: reconcile } : {}),
      },
      data: { stage: "canon" },
    });
  } catch (error) {
    saved = false;
    failure = error;
  }

  if (saved) {
    if (revision) {
      // Возврат на доработку снимает открытые согласования.
      await clearApprovals(payload, id);
    } else if (firstApproval && scope === "crossworld") {
      // Открываем согласования затронутых миров (кроме домашнего).
      await openApprovals(payload, entity);
    }
  }

  // Решение по заявке из пакета: заявка выходит из пакета; если в пакете
  // осталась одна заявка, пакет расформировывается.
  if (saved) await leaveBundle(payload, user, id);
  // v0.6.22 — предложение к канону применено к записи: сам черновик-предложение
  // больше не нужен, иначе в админ-панели оставалась вторая запись (дубль канона).
  if (saved && !revision && entity.proposalFor) {
    await cleanupProposal(payload, id);
  }

  refresh();

  const done = !saved
    ? null
    : revision
      ? "returned"
      : entity.proposalFor
        ? "proposal"
        : finalApproval
          ? "canon"
          : firstApproval
            ? scope === "multiverse"
              ? "forwarded-keeper"
              : "forwarded"
            : "canon";

  redirect(
    done
      ? withParam(back, "done", done)
      : withParam(
          back,
          "error",
          failure?.status === 409 ? "stale" : "denied",
        ),
  );
}
