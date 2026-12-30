import { savePicture } from "../../(cabinet)/workspace/materials/picture";

/** v0.6.30 — картинка записи обычным POST-запросом, а не серверным действием Next.js
 * (у действий тело ограничено 1 МБ — отсюда был 413). */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });

export async function POST(req: Request) {
  if (
    req.headers.get("origin") !==
    (process.env.NEXT_PUBLIC_SERVER_URL || "http://localhost:3001")
  )
    return json({ error: "Запрос отклонён." }, 403);

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return json({ error: "Не удалось прочитать файл." }, 400);
  }
  const result = await savePicture(form);
  if (!result.picture) return json({ error: result.error ?? "Не удалось загрузить изображение." }, 400);
  return json(result);
}
