import type { ProposalDiff } from "@/lib/proposals";
import s from "./review.module.css";

/**
 * REV-01 · v0.6.6 — сравнение предложения к канону: «Было» (версия основания, снятая при
 * создании предложения), «Предлагается» (поля самого предложения) и «Сейчас» (текущая версия
 * канона, если она успела уйти от основания). Колонка «Сейчас» появляется только тогда, когда
 * она хоть где-то отличается от «Было».
 */
export function ProposalView({
  targetName,
  targetHref,
  stale,
  diff,
}: {
  targetName: string;
  targetHref?: string | null;
  stale: boolean;
  diff: ProposalDiff;
}) {
  const hasCurrent =
    diff.rows.some((row) => row.current !== null) ||
    diff.text?.current !== null && diff.text?.current !== undefined;
  const empty = !diff.rows.length && !diff.text;

  return (
    <section className={s.diff} aria-label="Сравнение с каноном">
      <small className={s.diffTitle}>
        Предложение к записи{" "}
        {targetHref ? (
          <a href={targetHref}>«{targetName}»</a>
        ) : (
          `«${targetName}»`
        )}
      </small>
      {stale && (
        <p className={s.stale} role="status">
          Канон изменился после создания предложения — в колонке «Сейчас» показана его
          текущая версия. Чтобы применить предложение, подтвердите сверку при утверждении.
        </p>
      )}
      {empty ? (
        <p className={s.summary}>Предложение ничего не меняет в записи.</p>
      ) : (
        <>
          {diff.rows.length > 0 && (
            <table className={s.diffTable}>
              <thead>
                <tr>
                  <th scope="col">Поле</th>
                  <th scope="col">Было</th>
                  <th scope="col">Предлагается</th>
                  {hasCurrent && <th scope="col">Сейчас</th>}
                </tr>
              </thead>
              <tbody>
                {diff.rows.map((row) => (
                  <tr key={row.key}>
                    <th scope="row">{row.label}</th>
                    <td className={s.diffWas}>{row.was}</td>
                    <td className={s.diffNow}>{row.now}</td>
                    {hasCurrent && (
                      <td className={s.diffCur}>
                        {row.current === null ? "— как было" : row.current}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {diff.text && (
            <div className={s.diffText}>
              <div>
                <small>Было</small>
                <pre>{diff.text.was || "—"}</pre>
              </div>
              <div>
                <small>Предлагается</small>
                <pre>{diff.text.now || "—"}</pre>
              </div>
              {diff.text.current !== null && (
                <div>
                  <small>Сейчас</small>
                  <pre>{diff.text.current || "—"}</pre>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
