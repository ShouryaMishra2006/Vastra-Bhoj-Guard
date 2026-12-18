import { Keys } from '../domain/keys';
import type { FamilyGroupMembership, FamilyMemberRecord } from '../domain/types';
import { publishSqsMessage } from './aws-clients';
import { TableNames, type IDynamoStore } from './dynamo-store';

export class FamilyRepository {
  constructor(private readonly store: IDynamoStore) {}

  async createGroup(params: {
    readonly groupId: string;
    readonly groupName: string;
    readonly ownerSub: string;
    readonly ownerName: string;
    readonly ownerEmail: string;
    readonly nowMs?: number;
  }): Promise<FamilyGroupMembership> {
    const nowMs = params.nowMs ?? Date.now();
    const membership: FamilyGroupMembership = {
      userSub: params.ownerSub,
      groupId: params.groupId,
      groupName: params.groupName,
      role: 'OWNER',
      joinedAtMs: nowMs,
    };

    const member: FamilyMemberRecord = {
      groupId: params.groupId,
      userSub: params.ownerSub,
      name: params.ownerName,
      email: params.ownerEmail,
      role: 'OWNER',
      joinedAtMs: nowMs,
    };

    await this.store.transactWrite([
      {
        kind: 'Put',
        tableName: TableNames.userFamilyMembership,
        item: {
          PK: params.ownerSub,
          SK: Keys.familyGroupSk(params.groupId),
          ...membership,
        },
        condition: { mustNotExist: true, scopeForError: 'createGroupMembership' },
      },
      {
        kind: 'Put',
        tableName: TableNames.familyMembers,
        item: {
          PK: Keys.familyGroupPk(params.groupId),
          SK: Keys.familyMemberSk(params.ownerSub),
          ...member,
        },
        condition: { mustNotExist: true, scopeForError: 'createGroupMember' },
      },
    ]);

    return membership;
  }

  async joinGroup(params: {
    readonly groupId: string;
    readonly groupName: string;
    readonly userSub: string;
    readonly userName: string;
    readonly userEmail: string;
    readonly idempotencyKey: string;
    readonly nowMs?: number;
  }): Promise<FamilyGroupMembership> {
    const nowMs = params.nowMs ?? Date.now();
    const membership: FamilyGroupMembership = {
      userSub: params.userSub,
      groupId: params.groupId,
      groupName: params.groupName,
      role: 'MEMBER',
      joinedAtMs: nowMs,
    };

    const member: FamilyMemberRecord = {
      groupId: params.groupId,
      userSub: params.userSub,
      name: params.userName,
      email: params.userEmail,
      role: 'MEMBER',
      joinedAtMs: nowMs,
    };

    const lockExpiresAt = Math.floor(nowMs / 1000) + 86400;

    await this.store.transactWrite([
      {
        kind: 'Put',
        tableName: TableNames.idempotencyLocks,
        item: {
          PK: Keys.idempotencyPk('JOIN_FAMILY', params.idempotencyKey),
          SK: 'LOCK',
          expiresAt: lockExpiresAt,
        },
        condition: { mustNotExist: true, scopeForError: 'joinGroupIdempotency' },
      },
      {
        kind: 'Put',
        tableName: TableNames.userFamilyMembership,
        item: {
          PK: params.userSub,
          SK: Keys.familyGroupSk(params.groupId),
          ...membership,
        },
      },
      {
        kind: 'Put',
        tableName: TableNames.familyMembers,
        item: {
          PK: Keys.familyGroupPk(params.groupId),
          SK: Keys.familyMemberSk(params.userSub),
          ...member,
        },
      },
    ]);

    return membership;
  }

  async listGroupsForUser(userSub: string): Promise<FamilyGroupMembership[]> {
    const items = await this.store.query({
      tableName: TableNames.userFamilyMembership,
      pkValue: userSub,
      skBeginsWith: 'GROUP#',
    });
    return items.map((item) => ({
      userSub: String(item.userSub),
      groupId: String(item.groupId),
      groupName: String(item.groupName),
      role: (item.role as 'OWNER' | 'MEMBER') ?? 'MEMBER',
      joinedAtMs: Number(item.joinedAtMs),
    }));
  }

  async listMembersForGroup(groupId: string): Promise<FamilyMemberRecord[]> {
    const items = await this.store.query({
      tableName: TableNames.familyMembers,
      pkValue: Keys.familyGroupPk(groupId),
      skBeginsWith: 'MEMBER#',
    });
    return items.map((item) => ({
      groupId: String(item.groupId),
      userSub: String(item.userSub),
      name: String(item.name),
      email: String(item.email),
      role: (item.role as 'OWNER' | 'MEMBER') ?? 'MEMBER',
      joinedAtMs: Number(item.joinedAtMs),
    }));
  }

  async queueInviteEmail(params: {
    readonly groupId: string;
    readonly groupName: string;
    readonly invitedEmail: string;
    readonly invitedBySub: string;
    readonly invitedByName: string;
  }): Promise<{ readonly messageId: string; readonly mode: 'AWS_SQS' | 'LOCAL_BUFFER' }> {
    return publishSqsMessage('FAMILY_INVITE_QUEUE_URL', {
      type: 'FAMILY_GROUP_INVITE',
      ...params,
      queuedAtMs: Date.now(),
    });
  }
}
