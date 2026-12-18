import s from "./desk.module.css";
export function History({ value }: { value: unknown }) {
  if (!Array.isArray(value) || !value.length) return null;
  return (
    <details className={s.history} open={!!value.at(-1)?.note}>
      <summary>История рассмотрения · {value.length}</summary>
      {[...value].reverse().map((x, i) => (
        <div key={i}>
          <strong>{String(x?.action ?? "")}</strong> · {String(x?.by ?? "")} ·{" "}
          {new Date(x?.at).toLocaleString("ru-RU", { timeZone: "UTC" })} UTC
          {x?.note && <p>{String(x.note)}</p>}
        </div>
      ))}
    </details>
  );
}
