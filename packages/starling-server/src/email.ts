export type Email = { to: string; subject: string; text: string };

/**
 * Delivers one email, rejecting if the provider does not accept it. Each
 * provider (Cloudflare Email Service, Resend, Postmark) is one function of this type.
 */
export type EmailSender = (email: Email) => Promise<void>;

/** Prints emails instead of sending them, for development: sign-in codes appear in the server's output. */
export const consoleEmail: EmailSender = async ({ to, subject, text }) => {
  console.log(`\n[email to ${to}] ${subject}\n${text}\n`);
};

/**
 * Sends through Cloudflare Email Service's `send_email` binding, from an
 * address on a domain onboarded with `wrangler email sending enable <domain>`.
 */
export const cloudflareEmail =
  (binding: SendEmail, { from }: { from: string }): EmailSender =>
  async ({ to, subject, text }) => {
    await binding.send({ to, from, subject, text });
  };

/**
 * The sender a Worker's `vars` name: `SIGN_IN_EMAIL` of "console" prints codes
 * in development, "email-service" sends through the `EMAIL` binding from
 * `EMAIL_FROM`, and anything else refuses, so a deployment never prints codes
 * by default.
 */
export function signInEmail(env: {
  SIGN_IN_EMAIL?: string;
  EMAIL?: SendEmail;
  EMAIL_FROM?: string;
}): EmailSender {
  if (env.SIGN_IN_EMAIL === "console") return consoleEmail;
  if (env.SIGN_IN_EMAIL === "email-service" && env.EMAIL && env.EMAIL_FROM) {
    return cloudflareEmail(env.EMAIL, { from: env.EMAIL_FROM });
  }
  return unconfiguredEmail;
}

/** Refuses to send, for when no provider is configured. Production never falls back to printing codes, which would let anyone who reads the logs sign in as anyone. */
export const unconfiguredEmail: EmailSender = async () => {
  throw new Error("No email provider is configured, so sign-in codes cannot be sent");
};
