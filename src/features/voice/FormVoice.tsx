import type { ReactNode } from "react";
import type { FormFields, FormPage } from "@/contracts/forms";
import type { LanguageCode } from "@/domain/types";

interface Props {
  page: FormPage; language: LanguageCode; timeZone: string; example: string;
  onFields: (fields: FormFields) => void; onUrgent: () => void;
}

/** Shows nothing yet, so that a page can already hold it. */
export const FormVoice: (props: Props) => ReactNode = () => null;
