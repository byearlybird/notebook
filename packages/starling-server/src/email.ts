export type Email = { to: string; subject: string; text: string };

export type EmailSender = (email: Email) => Promise<void>;

export const consoleEmail: EmailSender = async ({ to, subject, text }) => {
  console.log(`\n[email to ${to}] ${subject}\n${text}\n`);
};

/** `from` has to be on a domain onboarded with `wrangler email sending enable <domain>`. */
const cloudflareEmail =
  (binding: SendEmail, { from }: { from: string }): EmailSender =>
  async ({ to, subject, text }) => {
    await binding.send({ to, from, subject, text });
  };

/**
 * Production never falls back to printing codes, which would let anyone who reads the logs sign in
 * as anyone.
 */
const unconfiguredEmail: EmailSender = async () => {
  throw new Error("No email provider is configured, so sign-in codes cannot be sent");
};

export function signInEmail(
  env: { SIGN_IN_EMAIL?: string; EMAIL?: SendEmail },
  { from }: { from: string },
): EmailSender {
  if (env.SIGN_IN_EMAIL === "console") return consoleEmail;
  if (env.SIGN_IN_EMAIL === "email-service" && env.EMAIL)
    return cloudflareEmail(env.EMAIL, { from });
  return unconfiguredEmail;
}
