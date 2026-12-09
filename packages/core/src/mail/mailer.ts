import type { Logger } from '../logger/index.js';

export interface MailMessage {
  to: string;
  subject: string;
  /** Plain-text body. */
  text: string;
  /** Optional HTML body. */
  html?: string;
}

/**
 * Sends transactional email. Real providers (SMTP, Postmark, SES...) implement
 * this behind `TOKENS.Mailer` so the provider can change without touching
 * business code (CLAUDE.md §4.3).
 */
export interface IMailer {
  send(message: MailMessage): Promise<void>;
}

/**
 * Development mailer: writes mails to the log instead of sending them.
 * Bodies can hold one-time links, so they are only logged when
 * `logBodies` is true (never in production).
 */
export class LogMailer implements IMailer {
  constructor(
    private readonly logger: Logger,
    private readonly options: { logBodies: boolean } = { logBodies: false },
  ) {}

  send(message: MailMessage): Promise<void> {
    this.logger.info(
      {
        mailTo: message.to,
        subject: message.subject,
        ...(this.options.logBodies ? { body: message.text } : {}),
      },
      'mail (not sent: LogMailer)',
    );
    return Promise.resolve();
  }
}

/** Test mailer: keeps every message in memory. */
export class RecordingMailer implements IMailer {
  readonly sent: MailMessage[] = [];

  send(message: MailMessage): Promise<void> {
    this.sent.push(message);
    return Promise.resolve();
  }

  /** Last message sent to `to`, if any. */
  lastTo(to: string): MailMessage | undefined {
    return this.sent.findLast((m) => m.to === to);
  }
}
