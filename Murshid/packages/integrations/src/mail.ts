import nodemailer from "nodemailer";

/** Outbound email (docs/ARCHITECTURE.md §15). SMTP only; Mailpit captures it in development. */
export interface MailAttachment {
  filename: string;
  content: string | Buffer;
  contentType: string;
}

export interface MailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  attachments?: MailAttachment[];
  /** Sent as a header so a mail server or a test can match the message to its delivery row. */
  deliveryId?: string;
}

export interface Mailer {
  send(message: MailMessage): Promise<{ messageId: string }>;
  verify(): Promise<void>;
}

export interface SmtpOptions {
  host: string;
  port: number;
  secure: boolean;
  user?: string;
  password?: string;
  from: string;
}

export function createSmtpMailer(options: SmtpOptions): Mailer {
  const transport = nodemailer.createTransport({
    host: options.host,
    port: options.port,
    secure: options.secure,
    auth: options.user ? { user: options.user, pass: options.password ?? "" } : undefined,
    // Development servers such as Mailpit don't offer STARTTLS; production relays should.
    ignoreTLS: !options.secure && !options.user,
  });
  return {
    async send(message) {
      const info = await transport.sendMail({
        from: options.from,
        to: message.to,
        subject: message.subject,
        html: message.html,
        text: message.text,
        attachments: message.attachments,
        headers: message.deliveryId ? { "X-Murshid-Delivery": message.deliveryId } : undefined,
      });
      return { messageId: String(info.messageId) };
    },
    async verify() {
      await transport.verify();
    },
  };
}

/** A mailer that only records messages, for tests and when no SMTP server is configured. */
export function createMemoryMailer(): Mailer & { sent: MailMessage[] } {
  const sent: MailMessage[] = [];
  return {
    sent,
    async send(message) {
      sent.push(message);
      return { messageId: `memory-${sent.length}` };
    },
    async verify() {},
  };
}
