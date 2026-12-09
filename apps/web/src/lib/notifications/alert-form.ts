import {
  notificationPreferencesSchema,
  quietHoursWindowSchema,
  type NotificationPreferencesDto,
} from '@app/shared';
import { z } from 'zod';

/**
 * Form shape for the alert settings page: quiet hours become a switch plus
 * three plain fields, checked with the shared window schema only when on.
 */
export const alertFormSchema = notificationPreferencesSchema
  .omit({ quietHours: true })
  .extend({
    quietEnabled: z.boolean(),
    quietFrom: z.string(),
    quietTo: z.string(),
    quietTimezone: z.string(),
  })
  .superRefine((form, ctx) => {
    if (!form.quietEnabled) return;
    const window = quietHoursWindowSchema.safeParse({
      from: form.quietFrom,
      to: form.quietTo,
      timezone: form.quietTimezone,
    });
    if (window.success) return;
    const field = { from: 'quietFrom', to: 'quietTo', timezone: 'quietTimezone' } as const;
    for (const issue of window.error.issues) {
      const key = issue.path[0];
      if (key === 'from' || key === 'to' || key === 'timezone') {
        ctx.addIssue({ code: 'custom', message: issue.message, path: [field[key]] });
      }
    }
  });
export type AlertForm = z.output<typeof alertFormSchema>;

const DEFAULT_QUIET = { from: '22:00', to: '07:00' };

/** The browser's time zone, used as the default for new quiet hours. */
export const browserTimeZone = (): string => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return 'UTC';
  }
};

export function toAlertForm(prefs: NotificationPreferencesDto, timeZone: string): AlertForm {
  const { quietHours, ...rest } = prefs;
  return {
    ...rest,
    quietEnabled: quietHours !== null,
    quietFrom: quietHours?.from ?? DEFAULT_QUIET.from,
    quietTo: quietHours?.to ?? DEFAULT_QUIET.to,
    quietTimezone: quietHours?.timezone ?? timeZone,
  };
}

export function toPreferences(form: AlertForm): NotificationPreferencesDto {
  const { quietEnabled, quietFrom, quietTo, quietTimezone, ...rest } = form;
  return {
    ...rest,
    quietHours: quietEnabled ? { from: quietFrom, to: quietTo, timezone: quietTimezone } : null,
  };
}
