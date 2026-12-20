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
    void loadGroups();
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
      setFeedback(`Created group "${data.membership.groupName}" (Code: ${data.membership.groupId}).`);
      await loadGroups();
    } else {
      setFeedback(data.error || 'Could not create group.');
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
      setFeedback(`Joined "${data.membership.groupName}". Your group is now linked for winter alerts.`);
      await loadGroups();
    } else {
      setFeedback(data.error || 'Could not join group.');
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
      setFeedback(`Invite sent to ${inviteEmail}. They will receive a link to join "${target.groupName}".`);
    } else {
      setFeedback(data.error || 'Could not send invite.');
    }
  }

  return (
    <div className="space-y-8 pb-8">
      <section className="rounded-3xl border border-neutral-200 bg-white p-6 sm:p-8 shadow-sm animate-fade-up">
        <span className="inline-flex items-center gap-2 rounded-full border border-neutral-200 bg-neutral-50 px-3 py-1 text-xs font-semibold text-neutral-800">
          <Users className="h-3.5 w-3.5" />
          Multi-Group Winter Safety Circle
        </span>
        <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-black sm:text-4xl">
          Family &amp; Wedding Travel Groups
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-neutral-600">
          Keep parents, relatives, and wedding guests connected across highway journeys. Everyone in your group receives instant fog advisories and roadside SOS alerts.
        </p>
      </section>

      {feedback && (
        <div className="rounded-2xl border border-black bg-neutral-950 p-4 text-sm font-medium text-white animate-fade-up">
          {feedback}
        </div>
      )}

      <div className="grid gap-6 md:grid-cols-3">
        <form onSubmit={handleCreateGroup} className="card-elevated space-y-4 rounded-3xl p-6 animate-fade-up stagger-1">
          <h2 className="flex items-center gap-2 font-display text-lg font-bold text-black">
            <PlusCircle className="h-5 w-5" /> Create a Group
          </h2>
          <p className="text-xs text-neutral-500">
            Start a new safety circle for a wedding trip or family journey.
          </p>
          <input
            required
            value={newGroupName}
            onChange={(e) => setNewGroupName(e.target.value)}
            placeholder="e.g., Parents Manali Escort"
            className="w-full rounded-xl border border-neutral-300 bg-white px-3.5 py-2.5 text-sm text-black focus:border-black focus:outline-none"
          />
          <button
            type="submit"
            className="btn-press w-full rounded-full bg-neutral-950 px-4 py-2.5 text-sm font-semibold text-white hover:bg-neutral-800"
          >
            Create Group
          </button>
        </form>

        <form onSubmit={handleJoinGroup} className="card-elevated space-y-4 rounded-3xl p-6 animate-fade-up stagger-2">
          <h2 className="flex items-center gap-2 font-display text-lg font-bold text-black">
            <Users className="h-5 w-5" /> Join an Existing Group
          </h2>
          <p className="text-xs text-neutral-500">
            Enter a group code shared by a relative or travel coordinator.
          </p>
          <input
            required
            value={joinGroupId}
            onChange={(e) => setJoinGroupId(e.target.value)}
            placeholder="Group Code"
            className="w-full rounded-xl border border-neutral-300 bg-white px-3.5 py-2.5 text-sm text-black focus:border-black focus:outline-none"
          />
          <input
            required
            value={joinGroupName}
            onChange={(e) => setJoinGroupName(e.target.value)}
            placeholder="Group Name"
            className="w-full rounded-xl border border-neutral-300 bg-white px-3.5 py-2.5 text-sm text-black focus:border-black focus:outline-none"
          />
          <button
            type="submit"
            className="btn-press w-full rounded-full bg-neutral-950 px-4 py-2.5 text-sm font-semibold text-white hover:bg-neutral-800"
          >
            Join Group
          </button>
        </form>

        <form onSubmit={handleInvite} className="card-elevated space-y-4 rounded-3xl p-6 animate-fade-up stagger-3">
          <h2 className="flex items-center gap-2 font-display text-lg font-bold text-black">
            <Mail className="h-5 w-5" /> Invite a Member
          </h2>
          <p className="text-xs text-neutral-500">
            Send an email invitation so relatives can follow live fog updates.
          </p>
          <select
            value={selectedGroup}
            onChange={(e) => setSelectedGroup(e.target.value)}
            className="w-full rounded-xl border border-neutral-300 bg-white px-3.5 py-2.5 text-sm text-black focus:border-black focus:outline-none"
          >
            {groups.map((g) => (
              <option key={g.groupId} value={g.groupId}>
                {g.groupName}
              </option>
            ))}
          </select>
          <input
            required
            type="email"
            value={inviteEmail}
            onChange={(e) => setInviteEmail(e.target.value)}
            placeholder="relative@example.com"
            className="w-full rounded-xl border border-neutral-300 bg-white px-3.5 py-2.5 text-sm text-black focus:border-black focus:outline-none"
          />
          <button
            type="submit"
            className="btn-press w-full rounded-full bg-neutral-950 px-4 py-2.5 text-sm font-semibold text-white hover:bg-neutral-800"
          >
            Send Family Invite
          </button>
        </form>
      </div>

      <section className="space-y-4 animate-fade-up stagger-4">
        <h2 className="font-display text-xl font-bold text-black">
          Your Linked Family Groups ({groups.length})
        </h2>
        <div className="grid gap-4 md:grid-cols-2">
          {groups.map((g) => (
            <div key={g.groupId} className="card-elevated rounded-3xl p-6 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-bold text-black">{g.groupName}</h3>
                  <div className="mt-0.5 text-xs font-mono text-neutral-500">Code: {g.groupId}</div>
                </div>
                <span className="rounded-full bg-neutral-100 px-3 py-1 text-xs font-semibold text-neutral-900">
                  {g.role}
                </span>
              </div>
              <div className="border-t border-neutral-200 pt-3 space-y-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                  Members ({g.members.length})
                </div>
                {g.members.map((m) => (
                  <div key={m.userSub} className="flex items-center justify-between text-xs text-neutral-800">
                    <span className="font-medium">{m.name}</span>
                    <span className="text-neutral-500">{m.email}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
