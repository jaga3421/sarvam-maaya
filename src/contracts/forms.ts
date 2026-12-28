import { z } from "zod";
import { FORM_PAGES, type FormFields } from "@/domain/form-fields";

export { FORM_PAGES } from "@/domain/form-fields";
export type { FormFields, FormPage } from "@/domain/form-fields";

export const FORM_WORDS = 600;
export const FormRequest = z.strictObject({
  page: z.enum(FORM_PAGES), words: z.string().trim().min(1).max(FORM_WORDS), timeZone: z.string().min(1).max(64),
});
export type FormRequest = z.infer<typeof FormRequest>;
export interface FormReply { fields: FormFields; /** Chest pain, fainting, no breath: show the fixed advice now. */ isUrgent: boolean }
/** `words` is "" when nothing was understood. */
export interface FormHeard { words: string }
