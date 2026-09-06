import { Resend } from "resend";

let client: Resend | null = null;

export function getResendClient(): Resend {
  if (!client) {
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) throw new Error("RESEND_API_KEY is not set");
    client = new Resend(apiKey);
  }
  return client;
}

export function resetResendClient(): void {
  client = null;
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
  const resend = getResendClient();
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
