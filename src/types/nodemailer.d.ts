// The small part of nodemailer used by src/lib/mail.ts (the package ships no types of its own).
declare module "nodemailer" {
  export type SendMailOptions = { from: string; to: string; subject: string; text: string; html?: string; headers?: Record<string, string> };
  export interface Transporter {
    sendMail(message: SendMailOptions): Promise<{ messageId: string; accepted: unknown[]; rejected: unknown[] }>;
  }
  export function createTransport(url: string | Record<string, unknown>): Transporter;
  const nodemailer: { createTransport: typeof createTransport };
  export default nodemailer;
}
