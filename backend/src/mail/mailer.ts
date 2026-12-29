import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import nodemailer from 'nodemailer';
import { sanitizeErrorMessage } from '../db/pool';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_OUTBOX_FILE = path.resolve(__dirname, '../../.dev-outbox/mail-outbox.jsonl');

export type MailKind = 'otp' | 'account_approved' | 'account_rejected' | 'welcome_member';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  kind: MailKind;
}

export interface MailDeliveryResult {
  delivered: boolean;
  channel: 'smtp' | 'webhook' | 'outbox';
  messageId: string;
}

export interface Mailer {
  send(message: MailMessage): Promise<MailDeliveryResult>;
}

export interface SmtpTransportLike {
  sendMail(options: {
    from: string;
    to: string;
    subject: string;
    text: string;
  }): Promise<{ messageId?: string }>;
}

function getDefaultFromAddress(): string {
  return (
    process.env.SMTP_FROM ||
    process.env.MAIL_FROM ||
    'N2 Dojo <no-reply@jlptn2.local>'
  ).trim();
}

function createSmtpTransportFromEnv(): SmtpTransportLike | null {
  const host = (process.env.SMTP_HOST ?? '').trim();
  if (!host) {
    return null;
  }

  const parsedPort = Number(process.env.SMTP_PORT || 587);
  const port = Number.isInteger(parsedPort) && parsedPort > 0 ? parsedPort : 587;
  const secure = process.env.SMTP_SECURE === 'true' || port === 465;
  const user = (process.env.SMTP_USER ?? '').trim();
  const pass = process.env.SMTP_PASS ?? '';

  return nodemailer.createTransport({
    host,
    port,
    secure,
    auth: user ? { user, pass } : undefined,
  });
}

export function createDefaultMailer(options?: {
  outboxFile?: string;
  smtpTransport?: SmtpTransportLike;
}): Mailer {
  const outboxFile = options?.outboxFile
    ? path.resolve(options.outboxFile)
    : process.env.MAIL_OUTBOX_FILE
      ? path.resolve(process.env.MAIL_OUTBOX_FILE)
      : DEFAULT_OUTBOX_FILE;

  let cachedEnvTransport: SmtpTransportLike | null | undefined;

  return {
    async send(message: MailMessage): Promise<MailDeliveryResult> {
      const fallbackMessageId = crypto.randomUUID();

      // 1. Priority: Real SMTP delivery (Nodemailer) or injected test transport
      const smtpTransport =
        options?.smtpTransport ??
        (cachedEnvTransport === undefined
          ? (cachedEnvTransport = createSmtpTransportFromEnv())
          : cachedEnvTransport);

      if (smtpTransport) {
        try {
          const info = await smtpTransport.sendMail({
            from: getDefaultFromAddress(),
            to: message.to,
            subject: message.subject,
            text: message.text,
          });
          const messageId = info?.messageId || fallbackMessageId;
          console.log(`[Mail SMTP] Sent ${message.kind} email to ${message.to} (id=${messageId})`);
          return {
            delivered: true,
            channel: 'smtp',
            messageId,
          };
        } catch (err) {
          console.error('[Mail SMTP Error]', sanitizeErrorMessage(err));
          throw new Error('Không thể gửi email qua SMTP lúc này. Vui lòng kiểm tra cấu hình SMTP.');
        }
      }

      // 2. Priority: Optional HTTP mail webhook
      const webhookUrl = (process.env.MAIL_WEBHOOK_URL ?? '').trim();
      if (webhookUrl) {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        const webhookToken = (process.env.MAIL_WEBHOOK_TOKEN ?? '').trim();
        if (webhookToken) {
          headers.Authorization = `Bearer ${webhookToken}`;
        }

        const resp = await fetch(webhookUrl, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            messageId: fallbackMessageId,
            from: getDefaultFromAddress(),
            to: message.to,
            subject: message.subject,
            text: message.text,
            kind: message.kind,
          }),
        });

        if (!resp.ok) {
          throw new Error(`Mail webhook responded with HTTP ${resp.status}`);
        }

        return {
          delivered: true,
          channel: 'webhook',
          messageId: fallbackMessageId,
        };
      }

      // 3. Fallback: Safe local dev outbox (disallowed in production)
      if (process.env.NODE_ENV === 'production') {
        throw new Error(
          'Máy chủ chưa cấu hình SMTP_HOST hoặc MAIL_WEBHOOK_URL để gửi email trong môi trường production.'
        );
      }

      try {
        await fs.mkdir(path.dirname(outboxFile), { recursive: true });
        const record = {
          messageId: fallbackMessageId,
          timestamp: new Date().toISOString(),
          kind: message.kind,
          to: message.to,
          subject: message.subject,
          text: message.text,
        };
        await fs.appendFile(outboxFile, `${JSON.stringify(record)}\n`, {
          encoding: 'utf-8',
          mode: 0o600,
        });
        console.log(
          `[Mail Outbox] Queued ${message.kind} email to ${message.to} (id=${fallbackMessageId})`
        );
      } catch (err) {
        console.error('[Mail Outbox Error]', sanitizeErrorMessage(err));
        throw new Error('Không thể ghi email vào hàng đợi gửi thư.');
      }

      return {
        delivered: true,
        channel: 'outbox',
        messageId: fallbackMessageId,
      };
    },
  };
}
