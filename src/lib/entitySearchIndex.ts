import type { CollectionBeforeValidateHook } from "payload";
import { searchIndexText } from "./searchText";

/**
 * FIND-01 · v0.6.5. Служебный столбец `searchText` собирается при каждом сохранении записи.
 * В него входят только разрешённые поля: название, псевдонимы, код, метки,
 * краткое описание и основной текст (без закрытых фрагментов и заметок ролей).
 * По этому столбцу ищет общая выдача; доступ к самой записи всё равно проверяет Payload.
 */
export const storeEntitySearchText: CollectionBeforeValidateHook = ({
  data,
}) => {
  if (!data) return data;
  const tags = Array.isArray(data.tags)
    ? data.tags.map((row: any) => row?.tag)
    : [];
  data.searchText = searchIndexText({
    name: data.name,
    aliases: data.aliases,
    code: data.code,
    summary: data.summary,
    tags,
    body: data.body,
  });
  return data;
};
