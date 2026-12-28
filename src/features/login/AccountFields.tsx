import { Field } from "@/components/ui/Field";
import { PasswordField } from "@/components/ui/PasswordField";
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
  return (
    <>
      <Field label="Email" name="email" type="email" inputMode="email" autoComplete="username" maxLength={255} enterKeyHint="next" required {...plain} error={errors.email} />
      <PasswordField
        label="Password" name="password" autoComplete={isNew ? "new-password" : "current-password"}
        maxLength={200} enterKeyHint="go" required {...plain} error={errors.password}
        hint={isNew ? `At least ${SHORTEST} characters. Keep it somewhere safe: we cannot give you a new one yet.` : undefined}
      />
    </>
  );
}
