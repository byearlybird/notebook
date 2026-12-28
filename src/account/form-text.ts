export function formText(form: FormData, name: string): string {
  const value = form.get(name);
  if (typeof value !== "string") throw new Error(`The form has no field named ${name}`);
  return value;
}
