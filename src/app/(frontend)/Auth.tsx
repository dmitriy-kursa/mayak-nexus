import { redirect } from "next/navigation";
import { session } from "./session";
import { Form } from "./Forms";
import s from "./archive.module.css";
export async function Auth({ mode }: { mode: "login" | "register" }) {
  if ((await session()).user) redirect("/profile");
  const signup = mode === "register",
    title = signup ? "Регистрация" : "Вход в архив";
  return (
    <main className={s.inner}>
      <p>
        <a href="/">Главная</a>　/　{title}
      </p>
      <div className={s.split}>
        <section>
          <small>
            Архив　/　{signup ? "Новая учётная запись" : "Личный кабинет"}
          </small>
          <h1>{title}</h1>
          <p>
            {signup
              ? "Вы получите роль «Посвящённый». Доступ к закрытым записям выдаётся отдельно для каждого мира."
              : "Войдите, чтобы открыть свой кабинет и посмотреть допуски к мирам."}
          </p>
          <Form signup={signup} />
        </section>
        <div
          aria-hidden="true"
          className={s.art}
          style={{ backgroundImage: `url(/images/backgrounds/${mode}.webp)` }}
        />
      </div>
    </main>
  );
}
