import { Resend } from "resend";
import { parseMailbox } from "@/lib/mail/display";

// One domain (RESEND_EXTRA_DOMAIN) may live in a second Resend account with its own key.
export type ResendAccount = "main" | "extra";

const KEY_ENV = { main: "RESEND_API_KEY", extra: "RESEND_EXTRA_API_KEY" } as const;

const clients: Partial<Record<ResendAccount, Resend>> = {};

export function getResendClient(account: ResendAccount = "main"): Resend {
  const apiKey = process.env[KEY_ENV[account]];
  if (!apiKey) throw new Error(`${KEY_ENV[account]} is not set`);
  return (clients[account] ??= new Resend(apiKey));
}

export function resetResendClient(): void {
  delete clients.main;
  delete clients.extra;
}

function accountForSender(from: string): ResendAccount {
  const hostname = parseMailbox(from).email.split("@")[1]?.toLowerCase();
  return hostname && hostname === process.env.RESEND_EXTRA_DOMAIN?.toLowerCase() ? "extra" : "main";
}

export interface SendEmailParams {
  from: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  replyTo?: string;
  subject: string;
  html: string;
  text: string;
  headers?: Record<string, string>;
  attachments?: { filename: string; content: string }[];
}

const MAX_ATTEMPTS = 3;

export async function sendEmailWithRetry(
  params: SendEmailParams,
  attempt = 1,
): Promise<{ id: string }> {
  const resend = getResendClient(accountForSender(params.from));
  const { data, error } = await resend.emails.send({
    from: params.from,
    to: params.to,
    cc: params.cc,
    bcc: params.bcc,
    replyTo: params.replyTo,
    subject: params.subject,
    html: params.html,
    text: params.text,
    headers: params.headers,
    attachments: params.attachments,
  });

  if (error) {
    if (error.name === "rate_limit_exceeded" && attempt < MAX_ATTEMPTS) {
      await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
      return sendEmailWithRetry(params, attempt + 1);
    }
    throw new Error(`Resend send failed: ${error.message}`);
  }

  return { id: data!.id };
}
