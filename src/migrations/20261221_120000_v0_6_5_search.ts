import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'
import { searchIndexText } from '../lib/searchText'

/**
 * FIND-01 · v0.6.5 — поиск внутри мира и по доступным мирам.
 *
 * Новые поля записи: «Псевдонимы» (`aliases`) и служебный «Поисковый текст» (`search_text`).
 * Уже опубликованные записи получают поисковый текст сразу, чтобы поиск по содержимому
 * работал до первого пересохранения. В индекс идут только разрешённые поля:
 * название, псевдонимы, код, метки, краткое описание и основной текст без закрытых фрагментов.
 *
 * Заполнение идёт через то же соединение и ту же транзакцию, что и ALTER TABLE:
 * иначе второе соединение ещё не увидит новых столбцов.
 */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
    ALTER TABLE "entities" ADD COLUMN IF NOT EXISTS "aliases" varchar;
    ALTER TABLE "entities" ADD COLUMN IF NOT EXISTS "search_text" varchar;
    ALTER TABLE "_entities_v" ADD COLUMN IF NOT EXISTS "version_aliases" varchar;
    ALTER TABLE "_entities_v" ADD COLUMN IF NOT EXISTS "version_search_text" varchar;
  `)

  const rowsResult: any = await db.execute(sql`
    SELECT "id", "name", "aliases", "code", "summary", "body"
    FROM "entities"
    WHERE "_status" = 'published'
  `)
  const docs: any[] = rowsResult?.rows ?? (Array.isArray(rowsResult) ? rowsResult : [])
  if (!docs.length) return

  const tagsResult: any = await db.execute(sql`
    SELECT "_parent_id" AS "parent", "tag" AS "tag" FROM "entities_tags"
  `)
  const tagRows: any[] = tagsResult?.rows ?? (Array.isArray(tagsResult) ? tagsResult : [])
  const tagsByDoc = new Map<number, string[]>()
  for (const row of tagRows) {
    const parent = Number(row.parent ?? row._parent_id)
    if (!Number.isSafeInteger(parent) || !row.tag) continue
    const list = tagsByDoc.get(parent)
    if (list) list.push(String(row.tag))
    else tagsByDoc.set(parent, [String(row.tag)])
  }

  for (const doc of docs) {
    const text = searchIndexText({
      name: doc.name,
      aliases: doc.aliases,
      code: doc.code,
      summary: doc.summary,
      tags: tagsByDoc.get(Number(doc.id)) ?? [],
      body: doc.body,
    })
    await db.execute(
      sql`UPDATE "entities" SET "search_text" = ${text} WHERE "id" = ${doc.id}`,
    )
  }
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
    ALTER TABLE "entities" DROP COLUMN IF EXISTS "aliases";
    ALTER TABLE "entities" DROP COLUMN IF EXISTS "search_text";
    ALTER TABLE "_entities_v" DROP COLUMN IF EXISTS "version_aliases";
    ALTER TABLE "_entities_v" DROP COLUMN IF EXISTS "version_search_text";
  `)
}
