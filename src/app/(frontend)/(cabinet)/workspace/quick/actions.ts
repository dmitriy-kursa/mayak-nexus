"use server";
import { revalidatePath } from "next/cache";
import type { QuickInput, QuickResult } from "./submit";
import { submitReport } from "./submit";
import { session } from "../../../session";

/** Серверное действие формы быстрой заявки: проверка входа и вызов ядра. */
export async function submitQuick(input: QuickInput): Promise<QuickResult> {
  const { payload, user } = await session();
  const result = await submitReport(payload, user, input);
  if (!result.error) {
    revalidatePath("/workspace/quick");
    revalidatePath("/workspace/materials");
    revalidatePath("/workspace");
    revalidatePath("/review");
  }
  return result;
}
