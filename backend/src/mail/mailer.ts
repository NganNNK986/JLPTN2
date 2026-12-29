import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sanitizeErrorMessage } from '../db/pool';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_OUTBOX_FILE = path.resolve(__dirname, '../../.dev-outbox/mail-outbox.jsonl');

export type MailKind = 'otp' | 'account_approved' | 'account_rejected';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  kind: MailKind;
}

export interface MailDeliveryResult {
  delivered: boolean;
  channel: 'webhook' | 'outbox';
  messageId: string;
}

export interface Mailer {
  send(message: MailMessage): Promise<MailDeliveryResult>;
}

export function createDefaultMailer(options?: { outboxFile?: string }): Mailer {
  const outboxFile = options?.outboxFile
    ? path.resolve(options.outboxFile)
    : process.env.MAIL_OUTBOX_FILE
      ? path.resolve(process.env.MAIL_OUTBOX_FILE)
      : DEFAULT_OUTBOX_FILE;

  return {
    async send(message: MailMessage): Promise<MailDeliveryResult> {
      const messageId = crypto.randomUUID();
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
            messageId,
            from: (process.env.MAIL_FROM ?? 'no-reply@jlptn2.local').trim(),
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
          messageId,
        };
      }

      // Safe local dev outbox: writes JSONL to gitignored file, never prints secrets to stdout
      try {
        await fs.mkdir(path.dirname(outboxFile), { recursive: true });
        const record = {
          messageId,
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
        console.log(`[Mail Outbox] Queued ${message.kind} email to ${message.to} (id=${messageId})`);
      } catch (err) {
        console.error('[Mail Outbox Error]', sanitizeErrorMessage(err));
        throw new Error('Không thể ghi email vào hàng đợi gửi thư.');
      }

      return {
        delivered: true,
        channel: 'outbox',
        messageId,
      };
    },
  };
}
