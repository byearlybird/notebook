import { formText } from "./form-text";

/** What's wrong with what `NewPasswordFields` holds, beyond what the browser checks. */
export function newPasswordProblem(form: FormData): string | null {
  const matches = formText(form, "password") === formText(form, "confirmation");
  return matches ? null : "The passwords don't match.";
}
