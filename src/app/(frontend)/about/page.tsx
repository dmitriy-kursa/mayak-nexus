import { atLeast } from "@/access";
import { session } from "../session";
import styles from "../archive.module.css";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "О проекте · Маяк Междумирье",
  description: "Общий архив НРИ-клуба «Маяк»: миры, канон и летописи.",
};

/**
 * v0.6.16 — «О проекте» переехал с главной на отдельную страницу (`/about`).
 * Текст и действие прежние: рассказать о клубе и предложить зарегистрироваться или
 * перейти к записям — в зависимости от того, кто смотрит страницу.
 */
export default async function AboutPage() {
  const { user } = await session();
  const staff = atLeast(user, "lorekeeper");
  return (
    <div className={styles.root}>
      <main>
        <section className={styles.block}>
          <section className={styles.cta}>
            <small>О проекте</small>
            <h2>Оставьте след в мультивселенной</h2>
            <p>
              «Маяк Междумирье» — общий архив НРИ-клуба «Маяк». Мастера
              предлагают истории, кураторы проверяют их, а хранители канона
              решают, что войдёт в летопись мира.
            </p>
            {!user ? (
              <a className={styles.gold} href="/register">
                Зарегистрироваться　↗
              </a>
            ) : staff ? (
              <a
                className={styles.gold}
                href="/admin/collections/entities/create"
              >
                Создать запись　↗
              </a>
            ) : (
              <a className={styles.gold} href="/worlds">
                К мирам ↗
              </a>
            )}
          </section>
        </section>
        <section className={styles.block}>
          <div className={styles.row}>
            <a className={styles.outline} href="/worlds">
              Исследовать миры　↗
            </a>
            <a className={styles.outline} href="/">
              На главную
            </a>
          </div>
        </section>
      </main>
    </div>
  );
}
