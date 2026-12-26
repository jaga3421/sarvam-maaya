import { useState } from "react";
import { CheckField } from "@/components/ui/CheckField";
import { Field } from "@/components/ui/Field";
import { checkNew, SHORTEST } from "./password";

export type AccountErrors = { email?: string; password?: string };

/** What is typed in the form, and what is wrong with it. A password is taken as it is, also with spaces around it. */
export function readAccount(form: HTMLFormElement, isNew: boolean): { email: string; password: string; errors: AccountErrors } {
  const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
  const [email, password] = [field("email").value.trim(), field("password").value];
  const wrongPassword = isNew ? checkNew(password) : password ? null : "Enter your password.";
  return {
    email, password,
    errors: { ...((!email || !field("email").validity.valid) && { email: "Enter your email address, such as name@mail.com." }), ...(wrongPassword && { password: wrongPassword }) },
  };
}

const plain = { autoCapitalize: "none", autoCorrect: "off", spellCheck: false } as const;

/** The names and the kinds of these fields are what password managers look for. */
export function AccountFields({ isNew, errors }: { isNew: boolean; errors: AccountErrors }) {
  const [isShown, setShown] = useState(false);
  return (
    <>
      <Field label="Email address" name="email" type="email" inputMode="email" autoComplete="username" maxLength={255} enterKeyHint="next" required {...plain} error={errors.email} />
      <Field
        label="Password" name="password" type={isShown ? "text" : "password"} autoComplete={isNew ? "new-password" : "current-password"}
        maxLength={200} enterKeyHint="go" required {...plain} error={errors.password}
        hint={isNew ? `At least ${SHORTEST} characters. We cannot send mail yet, so nobody can give you a new one if you forget it. Keep it somewhere safe.` : undefined}
      />
      <CheckField label="Show password" checked={isShown} onChange={setShown} />
    </>
  );
}
