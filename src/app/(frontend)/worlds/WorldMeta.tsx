import styles from "./worlds.module.css";

/**
 * v0.6.22 — жанр и система мира отдельными подписями, спокойным цветом:
 * раньше они сливались в одну строку и перетягивали внимание с названия.
 */
export function WorldMeta({
  genre,
  system,
}: {
  genre?: string | null;
  system?: string | null;
}) {
  if (!genre && !system) return null;
  return (
    <div className={styles.meta}>
      {genre && (
        <span className={styles.metaItem}>
          <span className={styles.metaLabel}>Жанр</span>
          <span className={styles.metaValue}>{genre}</span>
        </span>
      )}
      {system && (
        <span className={styles.metaItem}>
          <span className={styles.metaLabel}>Система</span>
          <span className={styles.metaValue}>{system}</span>
        </span>
      )}
    </div>
  );
}
