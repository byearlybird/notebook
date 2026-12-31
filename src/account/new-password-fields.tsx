import { MIN_PASSWORD_LENGTH } from "@byearlybird/starling-client";
import { DialogFormField } from "../shared/dialog-form";

export function NewPasswordFields({ label = "Password" }: { label?: string }) {
  return (
    <>
      <DialogFormField
        name="password"
        label={label}
        description={`At least ${MIN_PASSWORD_LENGTH} characters`}
        type="password"
        autoComplete="new-password"
        minLength={MIN_PASSWORD_LENGTH}
      />
      <DialogFormField
        name="confirmation"
        label="Repeat it"
        type="password"
        autoComplete="new-password"
      />
    </>
  );
}
