import type { MailMessage } from '@app/core';

/** Texts of the auth emails. Links point to the web app, which calls the API. */
export class AuthEmails {
  static verifyEmail(to: string, link: string, validHours: number): MailMessage {
    return {
      to,
      subject: 'Confirm your email address',
      text: [
        'Welcome! Please confirm your email address by opening this link:',
        '',
        link,
        '',
        `The link is valid for ${String(validHours)} hours. If you didn't sign up, ignore this email.`,
      ].join('\n'),
    };
  }

  static resetPassword(to: string, link: string, validMinutes: number): MailMessage {
    return {
      to,
      subject: 'Reset your password',
      text: [
        'Someone asked to reset the password for your account. To choose a new one, open:',
        '',
        link,
        '',
        `The link is valid for ${String(validMinutes)} minutes and works once.`,
        "If it wasn't you, ignore this email; your password stays the same.",
      ].join('\n'),
    };
  }
}
