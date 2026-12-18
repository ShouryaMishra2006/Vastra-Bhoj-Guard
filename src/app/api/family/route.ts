import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getServerSession } from '@/server/auth/session';
import { DomainError } from '@/server/domain/errors';
import { getServerContainer } from '@/server/runtime';

const FamilyActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('CREATE_GROUP'),
    groupName: z.string().min(2).max(80),
  }),
  z.object({
    action: z.literal('JOIN_GROUP'),
    groupId: z.string().min(3).max(64),
    groupName: z.string().min(2).max(80),
    idempotencyKey: z.string().min(4).max(80).optional(),
  }),
  z.object({
    action: z.literal('INVITE_MEMBER'),
    groupId: z.string().min(3).max(64),
    groupName: z.string().min(2).max(80),
    invitedEmail: z.string().email(),
  }),
]);

export async function GET() {
  const session = (await getServerSession()) ?? {
    userSub: 'demo-traveler-sub',
    email: 'aarav@fogshield.in',
    name: 'Aarav Verma',
  };
  const container = await getServerContainer();
  const memberships = await container.familyRepo.listGroupsForUser(session.userSub);
  const groupsWithMembers = await Promise.all(
    memberships.map(async (m) => ({
      ...m,
      members: await container.familyRepo.listMembersForGroup(m.groupId),
    })),
  );
  return NextResponse.json({ user: session, groups: groupsWithMembers });
}

export async function POST(req: Request) {
  try {
    const session = (await getServerSession()) ?? {
      userSub: 'demo-traveler-sub',
      email: 'aarav@fogshield.in',
      name: 'Aarav Verma',
    };
    const parsed = FamilyActionSchema.parse(await req.json());
    const container = await getServerContainer();

    if (parsed.action === 'CREATE_GROUP') {
      const groupId = `GRP-${Date.now().toString(36).toUpperCase()}`;
      const membership = await container.familyRepo.createGroup({
        groupId,
        groupName: parsed.groupName,
        ownerSub: session.userSub,
        ownerName: session.name,
        ownerEmail: session.email,
      });
      return NextResponse.json({ ok: true, membership }, { status: 201 });
    }

    if (parsed.action === 'JOIN_GROUP') {
      const membership = await container.familyRepo.joinGroup({
        groupId: parsed.groupId,
        groupName: parsed.groupName,
        userSub: session.userSub,
        userName: session.name,
        userEmail: session.email,
        idempotencyKey:
          parsed.idempotencyKey ?? `${session.userSub}:${parsed.groupId}:${Date.now()}`,
      });
      return NextResponse.json({ ok: true, membership });
    }

    const sqsReceipt = await container.familyRepo.queueInviteEmail({
      groupId: parsed.groupId,
      groupName: parsed.groupName,
      invitedEmail: parsed.invitedEmail,
      invitedBySub: session.userSub,
      invitedByName: session.name,
    });
    return NextResponse.json({ ok: true, inviteQueued: true, ...sqsReceipt }, { status: 202 });
  } catch (err) {
    if (err instanceof DomainError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.statusCode });
    }
    const message = err instanceof Error ? err.message : 'Family request failed';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
