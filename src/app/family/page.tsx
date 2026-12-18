'use client';

import React, { useEffect, useState } from 'react';
import { Mail, PlusCircle, Users } from 'lucide-react';
import type { FamilyGroupMembership, FamilyMemberRecord } from '@/server/domain/types';

interface GroupWithMembers extends FamilyGroupMembership {
  readonly members: readonly FamilyMemberRecord[];
}

export default function FamilyPage() {
  const [groups, setGroups] = useState<GroupWithMembers[]>([]);
  const [newGroupName, setNewGroupName] = useState('');
  const [joinGroupId, setJoinGroupId] = useState('GRP-SHARMA-HIMACHAL');
  const [joinGroupName, setJoinGroupName] = useState('Sharma Himachal Escort Group');
  const [inviteEmail, setInviteEmail] = useState('');
  const [selectedGroup, setSelectedGroup] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  async function loadGroups() {
    const res = await fetch('/api/family');
    const data = await res.json();
    const list: GroupWithMembers[] = data.groups ?? [];
    setGroups(list);
    if (list.length > 0 && !selectedGroup) {
      setSelectedGroup(list[0]?.groupId ?? '');
    }
  }

  useEffect(() => {
    loadGroups();
  }, []);

  async function handleCreateGroup(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/family', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'CREATE_GROUP', groupName: newGroupName }),
    });
    const data = await res.json();
    if (res.ok) {
      setNewGroupName('');
      setFeedback(`Created group "${data.membership.groupName}" (${data.membership.groupId}) via atomic bidirectional TransactWrite.`);
      await loadGroups();
    } else {
      setFeedback(data.error || 'Failed to create group');
    }
  }

  async function handleJoinGroup(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/family', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'JOIN_GROUP',
        groupId: joinGroupId,
        groupName: joinGroupName,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      setFeedback(`Joined "${data.membership.groupName}". Multi-family group membership active.`);
      await loadGroups();
    } else {
      setFeedback(data.error || 'Failed to join group');
    }
  }

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    const target = groups.find((g) => g.groupId === selectedGroup) ?? groups[0];
    if (!target) return;

    const res = await fetch('/api/family', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'INVITE_MEMBER',
        groupId: target.groupId,
        groupName: target.groupName,
        invitedEmail: inviteEmail,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      setInviteEmail('');
      setFeedback(`Queued invite to ${inviteEmail} via SQS Async Worker (${data.mode}, msg: ${data.messageId}).`);
    } else {
      setFeedback(data.error || 'Invite failed');
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Multi-Family Groups (Bidirectional Schema + SQS Invites)</h1>
        <p className="text-sm opacity-80">
          O(1) lookups in both directions (`UserFamilyMembership` + `FamilyMembers`) so travelers can belong to multiple family groups simultaneously.
        </p>
      </div>

      {feedback && (
        <div className="rounded-xl border border-sky-300 bg-sky-50 p-3 text-sm font-semibold text-sky-950">
          {feedback}
        </div>
      )}

      <div className="grid gap-6 md:grid-cols-3">
        <form onSubmit={handleCreateGroup} className="space-y-3 rounded-2xl border p-5" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}>
          <h2 className="flex items-center gap-2 font-bold"><PlusCircle className="h-5 w-5 text-sky-700" /> Create Family Group</h2>
          <input
            required
            value={newGroupName}
            onChange={(e) => setNewGroupName(e.target.value)}
            placeholder="e.g., Parents Manali Escort"
            className="w-full rounded-xl border px-3 py-2"
          />
          <button type="submit" className="w-full rounded-xl bg-sky-700 px-4 py-2.5 font-bold text-white hover:bg-sky-800">
            Create Group
          </button>
        </form>

        <form onSubmit={handleJoinGroup} className="space-y-3 rounded-2xl border p-5" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}>
          <h2 className="flex items-center gap-2 font-bold"><Users className="h-5 w-5 text-emerald-700" /> Join Another Group</h2>
          <input
            required
            value={joinGroupId}
            onChange={(e) => setJoinGroupId(e.target.value)}
            placeholder="Group ID"
            className="w-full rounded-xl border px-3 py-2 text-sm"
          />
          <input
            required
            value={joinGroupName}
            onChange={(e) => setJoinGroupName(e.target.value)}
            placeholder="Group Name"
            className="w-full rounded-xl border px-3 py-2 text-sm"
          />
          <button type="submit" className="w-full rounded-xl bg-emerald-700 px-4 py-2.5 font-bold text-white hover:bg-emerald-800">
            Join Group (Multi-Group)
          </button>
        </form>

        <form onSubmit={handleInvite} className="space-y-3 rounded-2xl border p-5" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}>
          <h2 className="flex items-center gap-2 font-bold"><Mail className="h-5 w-5 text-amber-700" /> SQS Relative Invite</h2>
          <select
            value={selectedGroup}
            onChange={(e) => setSelectedGroup(e.target.value)}
            className="w-full rounded-xl border px-3 py-2 text-sm"
          >
            {groups.map((g) => (
              <option key={g.groupId} value={g.groupId}>{g.groupName}</option>
            ))}
          </select>
          <input
            required
            type="email"
            value={inviteEmail}
            onChange={(e) => setInviteEmail(e.target.value)}
            placeholder="relative@example.com"
            className="w-full rounded-xl border px-3 py-2"
          />
          <button type="submit" className="w-full rounded-xl bg-amber-500 px-4 py-2.5 font-bold text-black hover:bg-amber-400">
            Send Async SQS Invite
          </button>
        </form>
      </div>

      <section className="space-y-4">
        <h2 className="text-xl font-bold">Your Linked Family Groups ({groups.length})</h2>
        <div className="grid gap-4 md:grid-cols-2">
          {groups.map((g) => (
            <div key={g.groupId} className="rounded-2xl border p-5" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}>
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-lg font-bold">{g.groupName}</h3>
                  <div className="font-mono text-xs opacity-70">{g.groupId} • Role: {g.role}</div>
                </div>
                <span className="rounded-full bg-sky-100 px-3 py-1 text-xs font-bold text-sky-800">
                  {g.members.length} member(s)
                </span>
              </div>
              <ul className="mt-4 space-y-2 border-t pt-3 text-sm">
                {g.members.map((m) => (
                  <li key={m.userSub} className="flex items-center justify-between">
                    <span>{m.name} ({m.email})</span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-semibold">{m.role}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
