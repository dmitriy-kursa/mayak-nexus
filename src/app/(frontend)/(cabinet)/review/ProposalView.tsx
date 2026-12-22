import type { ReactNode } from "react";
import type { ProposalDiff } from "@/lib/proposals";
import {
  FORMAT_BOLD,
  FORMAT_CODE,
  FORMAT_ITALIC,
  FORMAT_STRIKE,
  FORMAT_SUB,
  FORMAT_SUP,
  FORMAT_UNDERLINE,
  richBlocks,
  type RichBlock,
  type RichRun,
} from "@/lib/richDoc";
import s from "./review.module.css";

/** Фрагмент текста с разметкой: жирный, курсив, ссылки и т. д. */
function Run({ run }: { run: RichRun }) {
  let node: ReactNode = run.text;
  if (run.format & FORMAT_CODE) node = <code className={s.mdCode}>{node}</code>;
  if (run.format & FORMAT_SUP) node = <sup>{node}</sup>;
  if (run.format & FORMAT_SUB) node = <sub>{node}</sub>;
  if (run.format & FORMAT_STRIKE) node = <s>{node}</s>;
  if (run.format & FORMAT_UNDERLINE) node = <u>{node}</u>;
  if (run.format & FORMAT_ITALIC) node = <em>{node}</em>;
  if (run.format & FORMAT_BOLD) node = <strong>{node}</strong>;
  if (run.link)
    node = (
      <a className={s.mdLink} href={run.link} rel="noopener noreferrer">
        {node}
      </a>
    );
  return <>{node}</>;
}

/** Абзац, заголовок, цитата или пункт списка в том виде, как он размечен в тексте. */
function Block({ block }: { block: RichBlock }) {
  const runs = block.runs.length
    ? block.runs.map((run, index) => <Run key={index} run={run} />)
    : "—";
  if (block.kind === "heading") {
    const level = Math.min(6, Math.max(1, block.level ?? 2));
    const Tag = (["h1", "h2", "h3", "h4", "h5", "h6"] as const)[level - 1];
    return (
      <Tag className={s.mdH} data-level={level}>
        {runs}
      </Tag>
    );
  }
  if (block.kind === "quote")
    return <blockquote className={s.mdQuote}>{runs}</blockquote>;
  if (block.kind === "list") {
    const mark =
      block.checked === true
        ? "☑"
        : block.checked === false
          ? "☐"
          : block.ordered
            ? "1."
            : "•";
    return (
      <span className={s.mdListItem}>
        <span className={s.mdMark} aria-hidden="true">
          {mark}
        </span>
        <span>{runs}</span>
      </span>
    );
  }
  return <p className={s.mdP}>{runs}</p>;
}

function BlockList({ blocks }: { blocks: RichBlock[] }) {
  if (!blocks.length) return <p className={s.mdP}>—</p>;
  return (
    <div className={s.mdBlocks}>
      {blocks.map((block, index) => (
        <Block key={index} block={block} />
      ))}
    </div>
  );
}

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
  const hasBlockChanges = Boolean(
    diff.text?.blocks.some((row) => row.kind === "was" || row.kind === "now"),
  );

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
              <p className={s.diffLegend}>
                Основной текст по абзацам: <span aria-hidden="true">−</span> было ·{" "}
                <span aria-hidden="true">+</span> предлагается · = без изменений
              </p>
              {hasBlockChanges ? (
                <ol className={s.diffBlocks}>
                  {diff.text.blocks.map((row, index) => {
                    if (row.kind === "gap")
                      return (
                        <li key={index} className={s.block_gap} aria-label="пропуск">
                          …
                        </li>
                      );
                    const mark = row.kind === "was" ? "−" : row.kind === "now" ? "+" : "=";
                    const what =
                      row.kind === "was"
                        ? "было"
                        : row.kind === "now"
                          ? "предлагается"
                          : "без изменений";
                    const block = row.kind === "was" ? row.was : row.now;
                    if (!block) return null;
                    return (
                      <li key={index} className={s[`block_${row.kind}`]}>
                        <span aria-hidden="true">{mark}</span>
                        <span className={s.srOnly}>{what}: </span>
                        <Block block={block} />
                      </li>
                    );
                  })}
                </ol>
              ) : (
                <div>
                  <p className={s.diffLegend}>
                    Текст по абзацам совпадает — изменилось только оформление абзацев.
                  </p>
                  <BlockList blocks={richBlocks(diff.text.now)} />
                </div>
              )}
              {diff.text.current !== null && (
                <div>
                  <small>Сейчас</small>
                  <BlockList blocks={richBlocks(diff.text.current)} />
                </div>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
