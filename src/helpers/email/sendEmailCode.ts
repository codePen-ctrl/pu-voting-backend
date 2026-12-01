import { Resend } from "resend";

import { env } from "../../config/env.js";
import { verificationCodeEmail } from "./emailTemplates.js";

const resend = new Resend(env.RESEND_API_KEY);

export interface SendEmailCodeOptions {
  to: string;
  code: string;
}

export async function sendEmailCode(
  options: SendEmailCodeOptions,
): Promise<void> {
  const email = verificationCodeEmail(options.code);

  const { error } = await resend.emails.send({
    from: `${env.RESEND_FROM_NAME} <${env.RESEND_FROM_EMAIL}>`,
    to: [options.to],
    subject: email.subject,
    text: email.text,
    html: email.html,
  });

  if (error) {
    throw new Error(`Failed to send email: ${error.message}`);
  }
}
