/** A text field's value; a name no field has is a bug in the form. */
export function formText(form: FormData, name: string): string {
  const value = form.get(name);
  if (typeof value !== "string") throw new Error(`The form has no field named ${name}`);
  return value;
}
