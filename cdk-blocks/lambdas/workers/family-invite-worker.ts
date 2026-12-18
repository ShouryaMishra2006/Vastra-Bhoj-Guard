export interface SqsEvent {
  readonly Records: Array<{ readonly messageId: string; readonly body: string }>;
}

export async function handler(event: SqsEvent): Promise<{ readonly processed: number }> {
  let processed = 0;
  for (const record of event.Records) {
    const payload = JSON.parse(record.body) as {
      type?: string;
      groupId?: string;
      invitedEmail?: string;
      invitedByName?: string;
    };
    if (payload.type === 'FAMILY_GROUP_INVITE' && payload.invitedEmail) {
      // Production hook for SES / Pinpoint transactional email dispatch
      processed += 1;
    }
  }
  return { processed };
}
