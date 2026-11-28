"use client";

import * as React from "react";
import { AnimatePresence, LazyMotion, domAnimation, motion } from "framer-motion";
import { useQueryClient } from "@tanstack/react-query";
import {
  Activity as ActivityIcon,
  ArrowLeft,
  Check,
  Copy,
  Download,
  Plus,
  Receipt,
  Repeat,
  Scale,
  Sparkles,
  UserPlus,
  Users,
  Wallet,
} from "lucide-react";
import type {
  CreateSplitExpenseRequest,
  CreateSplitGroupRequest,
  CreateSplitSettlementRequest,
  RecurringCadence,
  SplitExpense,
  SplitGroup,
} from "@saas/contracts/splits";
import { useSession } from "@/lib/session";
import { useOrgBySlug } from "@/lib/use-org";
import { useApiQuery, qk } from "@/lib/query";
import { wrap } from "@/lib/api";
import { cn } from "@/lib/cn";
import {
  CATEGORY_META,
  GROUP_TYPE_META,
  formatBalancesList,
  formatCents,
  formatShortDate,
  groupExpensesByMonth,
} from "@/lib/splits-format";
import { AddExpenseSheet, type ParticipantOption } from "./add-expense-sheet";
import { SettleUpSheet, type SettleUpPrefill } from "./settle-up-sheet";
import { CreateGroupSheet } from "./create-group-sheet";
import { ExpenseDetailDrawer } from "./expense-detail-drawer";

type TabId = "groups" | "friends" | "activity" | "recurring";

export function OpenSplitApp({ orgSlug }: { orgSlug: string }) {
  const { client, target, token } = useSession();
  const queryClient = useQueryClient();
  const { org, loading: orgLoading } = useOrgBySlug(orgSlug);
  const orgId = org?.id ?? "";

  const [activeTab, setActiveTab] = React.useState<TabId>("groups");
  const [selectedGroupId, setSelectedGroupId] = React.useState<string | null>(null);
  const [addExpenseOpen, setAddExpenseOpen] = React.useState(false);
  const [createGroupOpen, setCreateGroupOpen] = React.useState(false);
  const [settlePrefill, setSettlePrefill] = React.useState<SettleUpPrefill | null>(null);
  const [detailExpense, setDetailExpense] = React.useState<SplitExpense | null>(null);
  const [addMemberName, setAddMemberName] = React.useState("");
  const [showAddMember, setShowAddMember] = React.useState(false);
  const [inviteCodeInput, setInviteCodeInput] = React.useState("");
  const [showJoinInvite, setShowJoinInvite] = React.useState(false);
  const [toast, setToast] = React.useState<{ text: string; undoExpenseId?: string } | null>(null);

  const showToast = React.useCallback((text: string, undoExpenseId?: string) => {
    setToast({ text, ...(undoExpenseId ? { undoExpenseId } : {}) });
    setTimeout(() => {
      setToast((curr) => (curr?.text === text ? null : curr));
    }, 4000);
  }, []);

  const profileQuery = useApiQuery(
    qk.profile(),
    () => wrap(async () => (await client.auth.getProfile()).user),
    { enabled: !!orgId },
  );

  const groupsQuery = useApiQuery(
    qk.splitGroups(orgId),
    () => wrap(async () => (await client.splits.listGroups(orgId)).groups),
    { enabled: !!orgId },
  );

  const balancesQuery = useApiQuery(
    qk.splitBalances(orgId),
    () => wrap(async () => client.splits.getBalances(orgId)),
    { enabled: !!orgId },
  );

  const expensesQuery = useApiQuery(
    qk.splitExpenses(orgId, selectedGroupId ?? undefined),
    () =>
      wrap(
        async () =>
          (
            await client.splits.listExpenses(
              orgId,
              selectedGroupId ? { groupId: selectedGroupId } : {},
            )
          ).expenses,
      ),
    { enabled: !!orgId },
  );

  const groupBalancesQuery = useApiQuery(
    qk.splitGroupBalances(orgId, selectedGroupId ?? "none"),
    () => wrap(async () => client.splits.getGroupBalances(orgId, selectedGroupId!)),
    { enabled: !!orgId && !!selectedGroupId },
  );

  const activityQuery = useApiQuery(
    qk.splitActivity(orgId),
    () => wrap(async () => (await client.splits.listActivity(orgId)).items),
    { enabled: !!orgId && activeTab === "activity" },
  );

  const recurringQuery = useApiQuery(
    qk.splitRecurring(orgId),
    () => wrap(async () => (await client.splits.listRecurring(orgId)).rules),
    { enabled: !!orgId && activeTab === "recurring" },
  );

  const commentsQuery = useApiQuery(
    qk.splitComments(orgId, detailExpense?.id ?? "none"),
    () => wrap(async () => (await client.splits.listComments(orgId, detailExpense!.id)).comments),
    { enabled: !!orgId && !!detailExpense },
  );

  const invalidateAll = React.useCallback(async () => {
    if (!orgId) return;
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["splitGroups", orgId] }),
      queryClient.invalidateQueries({ queryKey: ["splitBalances", orgId] }),
      queryClient.invalidateQueries({ queryKey: ["splitExpenses", orgId] }),
      queryClient.invalidateQueries({ queryKey: ["splitGroupBalances", orgId] }),
      queryClient.invalidateQueries({ queryKey: ["splitActivity", orgId] }),
      queryClient.invalidateQueries({ queryKey: ["splitRecurring", orgId] }),
    ]);
  }, [queryClient, orgId]);

  const groups = groupsQuery.data ?? [];
  const selectedGroup: SplitGroup | null = React.useMemo(
    () => groups.find((g) => g.id === selectedGroupId) ?? null,
    [groups, selectedGroupId],
  );

  const actorUserId = balancesQuery.data?.actorUserId ?? profileQuery.data?.id ?? "me";
  const actorName =
    profileQuery.data?.displayName || profileQuery.data?.email?.split("@")[0] || "You";

  const memberNames = React.useMemo(() => {
    const map = new Map<string, string>();
    map.set(actorUserId, "You");
    for (const g of groups) {
      for (const m of g.members) {
        map.set(m.userId, m.userId === actorUserId ? "You" : m.displayName);
      }
    }
    for (const f of balancesQuery.data?.friends ?? []) {
      if (!map.has(f.userId)) map.set(f.userId, f.displayName);
    }
    return map;
  }, [groups, balancesQuery.data, actorUserId]);

  const allParticipants = React.useMemo<ParticipantOption[]>(() => {
    const map = new Map<string, ParticipantOption>();
    map.set(actorUserId, { userId: actorUserId, displayName: `${actorName} (You)`, avatarColor: "#1CC29F" });
    for (const g of groups) {
      for (const m of g.members) {
        if (!map.has(m.userId)) {
          map.set(m.userId, {
            userId: m.userId,
            displayName: m.userId === actorUserId ? `${m.displayName} (You)` : m.displayName,
            avatarColor: m.avatarColor,
          });
        }
      }
    }
    return [...map.values()];
  }, [groups, actorUserId, actorName]);

  const handleCreateGroup = async (payload: CreateSplitGroupRequest) => {
    const res = await client.splits.createGroup(orgId, payload);
    await invalidateAll();
    setSelectedGroupId(res.group.id);
    setActiveTab("groups");
    showToast(`Created "${res.group.name}"`);
  };

  const handleCreateExpense = async (
    payload: CreateSplitExpenseRequest,
    recurring?: { cadence: RecurringCadence; nextRunDate: string } | null,
  ) => {
    await client.splits.createExpense(orgId, payload);
    if (recurring) {
      await client.splits.createRecurring(orgId, {
        groupId: payload.groupId ?? null,
        description: payload.description,
        cadence: recurring.cadence,
        nextRunDate: recurring.nextRunDate,
        expenseTemplate: payload,
      });
    }
    await invalidateAll();
    showToast(`Added "${payload.description}"`);
  };

  const handleSettleUp = async (payload: CreateSplitSettlementRequest) => {
    await client.splits.createSettlement(orgId, payload);
    await invalidateAll();
    showToast("Payment recorded");
  };

  const handleDeleteExpense = async (expenseId: string) => {
    await client.splits.deleteExpense(orgId, expenseId, false);
    await invalidateAll();
    showToast("Expense deleted", expenseId);
  };

  const handleRestoreExpense = async (expenseId: string) => {
    await client.splits.deleteExpense(orgId, expenseId, true);
    await invalidateAll();
    showToast("Expense restored");
  };

  const handleAddComment = async (expenseId: string, body: string) => {
    await client.splits.addComment(orgId, expenseId, { body, authorName: actorName });
    await queryClient.invalidateQueries({ queryKey: qk.splitComments(orgId, expenseId) });
    await queryClient.invalidateQueries({ queryKey: qk.splitActivity(orgId) });
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedGroupId || !addMemberName.trim()) return;
    await client.splits.addGroupMember(orgId, selectedGroupId, {
      displayName: addMemberName.trim(),
    });
    setAddMemberName("");
    setShowAddMember(false);
    await invalidateAll();
    showToast("Added member to group");
  };

  const handleJoinInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteCodeInput.trim()) return;
    const res = await client.splits.joinInvite(orgId, inviteCodeInput.trim());
    setInviteCodeInput("");
    setShowJoinInvite(false);
    setSelectedGroupId(res.group.id);
    await invalidateAll();
    showToast(`Joined "${res.group.name}"`);
  };

  const handleCopyInvite = async (inviteCode: string) => {
    await navigator.clipboard.writeText(inviteCode);
    showToast(`Copied invite code: ${inviteCode}`);
  };

  const handleExportCsv = async (groupId?: string) => {
    const qs = new URLSearchParams({ format: "csv" });
    if (groupId) qs.set("groupId", groupId);
    const url = `${target.url}/v1/organizations/${encodeURIComponent(orgId)}/splits/export?${qs.toString()}`;
    const res = await fetch(url, {
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const dlUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = dlUrl;
    a.download = groupId ? `opensplit-${groupId}.csv` : "opensplit-ledger.csv";
    a.click();
    URL.revokeObjectURL(dlUrl);
    showToast("Exported CSV ledger");
  };

  if (orgLoading || !org) {
    return (
      <div className="space-y-4">
        <div className="h-28 animate-pulse rounded-3xl bg-muted" />
        <div className="h-20 animate-pulse rounded-2xl bg-muted" />
        <div className="h-20 animate-pulse rounded-2xl bg-muted" />
      </div>
    );
  }

  const balances = balancesQuery.data;
  const expenses = expensesQuery.data ?? [];
  const monthBuckets = groupExpensesByMonth(expenses);

  return (
    <LazyMotion features={domAnimation}>
      <div className="mx-auto max-w-5xl pb-20 md:pb-8">
        {/* Top Hero Summary Bar */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ type: "spring", stiffness: 360, damping: 30 }}
          className="mb-6 overflow-hidden rounded-3xl bg-gradient-to-br from-[#1CC29F] via-[#17B393] to-teal-700 p-5 text-white shadow-lg"
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-widest text-white/80">
                Overall balance
              </p>
              <div className="mt-1 flex flex-wrap items-baseline gap-2">
                {!balances || balances.overallBalances.length === 0 ? (
                  <span className="text-2xl font-extrabold tracking-tight">All settled up</span>
                ) : (
                  balances.overallBalances.map((b) => (
                    <span
                      key={b.currency}
                      className="text-2xl font-extrabold tabular-nums tracking-tight"
                    >
                      {b.amountCents >= 0 ? "+" : ""}
                      {formatCents(b.amountCents, b.currency)}
                    </span>
                  ))
                )}
              </div>
              <div className="mt-2 flex flex-wrap gap-3 text-xs font-medium text-white/90">
                <span>
                  You are owed:{" "}
                  <strong className="tabular-nums">
                    {balances?.youAreOwed.length ? formatBalancesList(balances.youAreOwed) : "$0.00"}
                  </strong>
                </span>
                <span>·</span>
                <span>
                  You owe:{" "}
                  <strong className="tabular-nums">
                    {balances?.youOwe.length ? formatBalancesList(balances.youOwe) : "$0.00"}
                  </strong>
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCreateGroupOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3.5 py-2 text-xs font-bold text-white backdrop-blur-sm transition hover:bg-white/25 active:scale-95"
              >
                <Users className="h-3.5 w-3.5" /> New group
              </button>
              <button
                type="button"
                onClick={() => setAddExpenseOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-bold text-[#149A7E] shadow-sm transition hover:bg-white/95 active:scale-95"
              >
                <Plus className="h-4 w-4 stroke-[2.5]" /> Add expense
              </button>
            </div>
          </div>
        </motion.div>

        {/* Segmented Primary Tabs (Splitwise style) */}
        <div className="mb-5 flex items-center justify-between gap-3">
          <div className="relative inline-flex rounded-2xl bg-secondary p-1">
            {(
              [
                { id: "groups", label: "Groups", icon: Users },
                { id: "friends", label: "Friends", icon: Wallet },
                { id: "activity", label: "Activity", icon: ActivityIcon },
                { id: "recurring", label: "Recurring", icon: Repeat },
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.id;
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab.id);
                    if (tab.id !== "groups") setSelectedGroupId(null);
                  }}
                  className={cn(
                    "relative z-10 flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors sm:text-sm",
                    active ? "text-foreground" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="opensplitMainTab"
                      transition={{ type: "spring", stiffness: 420, damping: 32 }}
                      className="absolute inset-0 -z-10 rounded-xl bg-background shadow-xs"
                    />
                  )}
                  <Icon className="h-4 w-4" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="hidden items-center gap-2 sm:flex">
            <button
              type="button"
              onClick={() => setShowJoinInvite((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1.5 text-xs font-semibold text-muted-foreground transition hover:text-foreground"
            >
              <UserPlus className="h-3.5 w-3.5" /> Join code
            </button>
            <button
              type="button"
              onClick={() => handleExportCsv(selectedGroupId ?? undefined)}
              className="inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1.5 text-xs font-semibold text-muted-foreground transition hover:text-foreground"
            >
              <Download className="h-3.5 w-3.5" /> Export CSV
            </button>
          </div>
        </div>

        {/* Join by Invite Code inline bar */}
        <AnimatePresence>
          {showJoinInvite && (
            <motion.form
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              onSubmit={handleJoinInvite}
              className="mb-4 flex items-center gap-2 overflow-hidden rounded-2xl border bg-card p-3"
            >
              <input
                type="text"
                value={inviteCodeInput}
                onChange={(e) => setInviteCodeInput(e.target.value)}
                placeholder="Paste group invite code…"
                className="flex-1 rounded-xl border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[#1CC29F]"
              />
              <button
                type="submit"
                className="rounded-xl bg-[#1CC29F] px-4 py-2 text-xs font-bold text-white"
              >
                Join group
              </button>
            </motion.form>
          )}
        </AnimatePresence>

        {/* Main Content Switcher */}
        <AnimatePresence mode="wait">
          {/* ── GROUPS LIST ─────────────────────────────────────────── */}
          {activeTab === "groups" && !selectedGroup && (
            <motion.div
              key="groups-list"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.16 }}
              className="space-y-3"
            >
              {groups.length === 0 ? (
                <div className="flex flex-col items-center rounded-3xl border border-dashed bg-card/50 px-6 py-14 text-center">
                  <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#1CC29F]/15 text-2xl">
                    ✨
                  </div>
                  <h3 className="text-base font-bold">Start your first group</h3>
                  <p className="mt-1 max-w-sm text-sm text-muted-foreground">
                    Split trips, apartment bills, or dinners with zero daily limits and automatic
                    debt simplification.
                  </p>
                  <button
                    type="button"
                    onClick={() => setCreateGroupOpen(true)}
                    className="mt-5 inline-flex items-center gap-1.5 rounded-full bg-[#1CC29F] px-5 py-2.5 text-sm font-bold text-white shadow-md transition active:scale-95"
                  >
                    <Plus className="h-4 w-4" /> Create a group
                  </button>
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  {groups.map((group, idx) => {
                    const summary = balances?.groups.find((g) => g.groupId === group.id);
                    const meta = GROUP_TYPE_META[group.type] ?? GROUP_TYPE_META.other;
                    const primaryBal = summary?.actorBalances[0];
                    return (
                      <motion.button
                        key={group.id}
                        type="button"
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: idx * 0.04, type: "spring", stiffness: 360, damping: 28 }}
                        whileTap={{ scale: 0.985 }}
                        onClick={() => setSelectedGroupId(group.id)}
                        className="group flex items-center gap-4 rounded-2xl border bg-card p-4 text-left shadow-xs transition hover:border-[#1CC29F]/50 hover:shadow-md"
                      >
                        <div
                          className={cn(
                            "flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br text-2xl text-white shadow-sm",
                            meta.gradient,
                          )}
                        >
                          {meta.emoji}
                        </div>
                        <div className="min-w-0 flex-1">
                          <h3 className="truncate text-base font-bold group-hover:text-[#1CC29F]">
                            {group.name}
                          </h3>
                          <p className="text-xs text-muted-foreground">
                            {group.members.length}{" "}
                            {group.members.length === 1 ? "member" : "members"} ·{" "}
                            {group.defaultCurrency}
                          </p>
                          <div className="mt-1.5 text-xs font-semibold tabular-nums">
                            {!primaryBal ? (
                              <span className="text-muted-foreground">Settled up</span>
                            ) : primaryBal.amountCents > 0 ? (
                              <span className="text-[#1CC29F]">
                                you are owed {formatCents(primaryBal.amountCents, primaryBal.currency)}
                              </span>
                            ) : (
                              <span className="text-[#FF652F]">
                                you owe {formatCents(-primaryBal.amountCents, primaryBal.currency)}
                              </span>
                            )}
                          </div>
                        </div>
                      </motion.button>
                    );
                  })}
                </div>
              )}
            </motion.div>
          )}

          {/* ── GROUP DETAIL VIEW ───────────────────────────────────── */}
          {activeTab === "groups" && selectedGroup && (
            <motion.div
              key={`group-${selectedGroup.id}`}
              initial={{ opacity: 0, x: 18 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -18 }}
              transition={{ type: "spring", stiffness: 380, damping: 32 }}
              className="space-y-5"
            >
              {/* Group Cover Header */}
              <div className="overflow-hidden rounded-3xl border bg-card shadow-xs">
                <div
                  className={cn(
                    "bg-gradient-to-r p-5 text-white",
                    (GROUP_TYPE_META[selectedGroup.type] ?? GROUP_TYPE_META.other).gradient,
                  )}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedGroupId(null)}
                    className="mb-3 inline-flex items-center gap-1 rounded-full bg-black/20 px-3 py-1 text-xs font-semibold text-white backdrop-blur-xs transition hover:bg-black/30"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" /> All groups
                  </button>
                  <div className="flex items-end justify-between gap-3">
                    <div>
                      <h2 className="text-2xl font-extrabold tracking-tight">
                        {selectedGroup.name}
                      </h2>
                      <p className="mt-0.5 text-xs text-white/85">
                        {selectedGroup.members.map((m) => m.displayName).join(", ")}
                      </p>
                    </div>
                    <span className="text-3xl">
                      {(GROUP_TYPE_META[selectedGroup.type] ?? GROUP_TYPE_META.other).emoji}
                    </span>
                  </div>
                </div>

                {/* Splitwise Horizontal Action Pill Bar */}
                <div className="flex gap-2 overflow-x-auto border-t bg-card px-4 py-3">
                  <button
                    type="button"
                    onClick={() => {
                      const firstTransfer = groupBalancesQuery.data?.transfers[0];
                      if (firstTransfer) {
                        setSettlePrefill({
                          groupId: selectedGroup.id,
                          fromUserId: firstTransfer.fromUserId,
                          fromName: memberNames.get(firstTransfer.fromUserId) ?? firstTransfer.fromUserId,
                          toUserId: firstTransfer.toUserId,
                          toName: memberNames.get(firstTransfer.toUserId) ?? firstTransfer.toUserId,
                          currency: firstTransfer.currency,
                          amountCents: firstTransfer.amountCents,
                        });
                      } else {
                        showToast("Everyone in this group is already settled up!");
                      }
                    }}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#FF652F] px-4 py-1.5 text-xs font-bold text-white shadow-xs transition active:scale-95"
                  >
                    <Scale className="h-3.5 w-3.5" /> Settle up
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAddMember((v) => !v)}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-full border bg-secondary/50 px-3.5 py-1.5 text-xs font-semibold transition active:scale-95"
                  >
                    <UserPlus className="h-3.5 w-3.5" /> Add member
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCopyInvite(selectedGroup.inviteCode)}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-full border bg-secondary/50 px-3.5 py-1.5 text-xs font-semibold transition active:scale-95"
                  >
                    <Copy className="h-3.5 w-3.5" /> Invite code
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportCsv(selectedGroup.id)}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-full border bg-secondary/50 px-3.5 py-1.5 text-xs font-semibold transition active:scale-95"
                  >
                    <Download className="h-3.5 w-3.5" /> Export CSV
                  </button>
                </div>

                {/* Inline Add Member form */}
                <AnimatePresence>
                  {showAddMember && (
                    <motion.form
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      onSubmit={handleAddMember}
                      className="flex items-center gap-2 overflow-hidden border-t bg-secondary/30 px-4 py-3"
                    >
                      <input
                        type="text"
                        value={addMemberName}
                        onChange={(e) => setAddMemberName(e.target.value)}
                        placeholder="Friend's name"
                        className="flex-1 rounded-xl border bg-background px-3 py-1.5 text-sm outline-none focus:ring-2 focus:ring-[#1CC29F]"
                      />
                      <button
                        type="submit"
                        className="rounded-xl bg-[#1CC29F] px-4 py-1.5 text-xs font-bold text-white"
                      >
                        Add
                      </button>
                    </motion.form>
                  )}
                </AnimatePresence>
              </div>

              {/* Simplified Debts Card */}
              <div className="rounded-2xl border bg-card p-4">
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    <Sparkles className="h-3.5 w-3.5 text-[#1CC29F]" /> Simplified balances
                  </h3>
                  {groupBalancesQuery.data?.totalSpent.length ? (
                    <span className="text-xs font-semibold tabular-nums text-muted-foreground">
                      Total spent: {formatBalancesList(groupBalancesQuery.data.totalSpent)}
                    </span>
                  ) : null}
                </div>

                {!groupBalancesQuery.data || groupBalancesQuery.data.transfers.length === 0 ? (
                  <p className="text-sm font-medium text-[#1CC29F]">
                    ✓ Everyone in {selectedGroup.name} is settled up!
                  </p>
                ) : (
                  <div className="space-y-2">
                    {groupBalancesQuery.data.transfers.map((t, idx) => {
                      const fromName = memberNames.get(t.fromUserId) ?? t.fromUserId;
                      const toName = memberNames.get(t.toUserId) ?? t.toUserId;
                      return (
                        <div
                          key={`${t.fromUserId}-${t.toUserId}-${t.currency}-${idx}`}
                          className="flex items-center justify-between gap-3 rounded-xl bg-secondary/45 px-3.5 py-2.5"
                        >
                          <p className="text-sm">
                            <strong>{fromName}</strong> owes <strong>{toName}</strong>{" "}
                            <span className="font-bold tabular-nums text-[#FF652F]">
                              {formatCents(t.amountCents, t.currency)}
                            </span>
                          </p>
                          <button
                            type="button"
                            onClick={() =>
                              setSettlePrefill({
                                groupId: selectedGroup.id,
                                fromUserId: t.fromUserId,
                                fromName,
                                toUserId: t.toUserId,
                                toName,
                                currency: t.currency,
                                amountCents: t.amountCents,
                              })
                            }
                            className="shrink-0 rounded-full bg-[#1CC29F]/15 px-3 py-1 text-xs font-bold text-[#149A7E] transition hover:bg-[#1CC29F] hover:text-white active:scale-95 dark:text-[#1CC29F]"
                          >
                            Settle
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Month-Grouped Expenses List */}
              {monthBuckets.length === 0 ? (
                <div className="rounded-2xl border border-dashed bg-card/40 p-10 text-center">
                  <Receipt className="mx-auto mb-2 h-8 w-8 text-muted-foreground/60" />
                  <p className="text-sm font-semibold">No expenses in this group yet</p>
                  <button
                    type="button"
                    onClick={() => setAddExpenseOpen(true)}
                    className="mt-3 rounded-full bg-[#1CC29F] px-4 py-1.5 text-xs font-bold text-white"
                  >
                    Add first expense
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  {monthBuckets.map((bucket) => (
                    <div key={bucket.monthKey} className="space-y-2">
                      <h4 className="px-1 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        {bucket.label}
                      </h4>
                      <div className="divide-y overflow-hidden rounded-2xl border bg-card">
                        {bucket.items.map((exp) => {
                          const { month, day } = formatShortDate(exp.expenseDate);
                          const cat = CATEGORY_META[exp.category] ?? CATEGORY_META.general;
                          const payerName = memberNames.get(exp.paidByUserId) ?? "Someone";
                          const actorPaid =
                            exp.payers.find((p) => p.userId === actorUserId)?.paidCents ?? 0;
                          const actorOwed =
                            exp.shares.find((s) => s.userId === actorUserId)?.owedCents ?? 0;
                          const actorNet = actorPaid - actorOwed;
                          return (
                            <motion.button
                              key={exp.id}
                              type="button"
                              whileTap={{ scale: 0.99 }}
                              onClick={() => setDetailExpense(exp)}
                              className="flex w-full items-center gap-3.5 px-4 py-3 text-left transition hover:bg-secondary/40"
                            >
                              <div className="w-9 shrink-0 text-center">
                                <p className="text-[10px] font-bold uppercase text-muted-foreground">
                                  {month}
                                </p>
                                <p className="text-base font-extrabold leading-none tabular-nums">
                                  {day}
                                </p>
                              </div>
                              <div
                                className={cn(
                                  "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-lg",
                                  cat.bg,
                                )}
                              >
                                {cat.emoji}
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-semibold">{exp.description}</p>
                                <p className="truncate text-xs text-muted-foreground">
                                  {payerName} paid{" "}
                                  <span className="tabular-nums font-medium">
                                    {formatCents(exp.amountCents, exp.currency)}
                                  </span>
                                </p>
                              </div>
                              <div className="shrink-0 text-right">
                                {actorNet > 0 ? (
                                  <>
                                    <p className="text-[11px] font-medium text-[#1CC29F]">
                                      you lent
                                    </p>
                                    <p className="text-sm font-bold tabular-nums text-[#1CC29F]">
                                      {formatCents(actorNet, exp.currency)}
                                    </p>
                                  </>
                                ) : actorNet < 0 ? (
                                  <>
                                    <p className="text-[11px] font-medium text-[#FF652F]">
                                      you borrowed
                                    </p>
                                    <p className="text-sm font-bold tabular-nums text-[#FF652F]">
                                      {formatCents(-actorNet, exp.currency)}
                                    </p>
                                  </>
                                ) : (
                                  <p className="text-xs text-muted-foreground">not involved</p>
                                )}
                              </div>
                            </motion.button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </motion.div>
          )}

          {/* ── FRIENDS TAB ─────────────────────────────────────────── */}
          {activeTab === "friends" && (
            <motion.div
              key="friends-tab"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              className="space-y-2.5"
            >
              {!balances || balances.friends.length === 0 ? (
                <div className="rounded-3xl border border-dashed bg-card/40 p-12 text-center">
                  <p className="text-sm font-semibold">No friends yet</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Add people to a group and their cross-group balances appear here automatically.
                  </p>
                </div>
              ) : (
                <div className="divide-y overflow-hidden rounded-2xl border bg-card">
                  {balances.friends.map((friend) => {
                    const primary = friend.netBalances[0];
                    return (
                      <div
                        key={friend.userId}
                        className="flex items-center justify-between gap-3 px-4 py-3.5"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <span
                            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                            style={{ backgroundColor: friend.avatarColor }}
                          >
                            {friend.displayName.slice(0, 2).toUpperCase()}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-bold">{friend.displayName}</p>
                            <p className="text-xs text-muted-foreground">
                              {friend.sharedGroupIds.length}{" "}
                              {friend.sharedGroupIds.length === 1 ? "shared group" : "shared groups"}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-3">
                          <div className="text-right">
                            {!primary ? (
                              <span className="text-xs text-muted-foreground">settled up</span>
                            ) : primary.amountCents > 0 ? (
                              <>
                                <p className="text-[11px] font-medium text-[#1CC29F]">owes you</p>
                                <p className="text-sm font-bold tabular-nums text-[#1CC29F]">
                                  {formatCents(primary.amountCents, primary.currency)}
                                </p>
                              </>
                            ) : (
                              <>
                                <p className="text-[11px] font-medium text-[#FF652F]">you owe</p>
                                <p className="text-sm font-bold tabular-nums text-[#FF652F]">
                                  {formatCents(-primary.amountCents, primary.currency)}
                                </p>
                              </>
                            )}
                          </div>
                          {primary && (
                            <button
                              type="button"
                              onClick={() =>
                                setSettlePrefill({
                                  groupId: friend.sharedGroupIds[0] ?? null,
                                  fromUserId:
                                    primary.amountCents < 0 ? actorUserId : friend.userId,
                                  fromName:
                                    primary.amountCents < 0 ? "You" : friend.displayName,
                                  toUserId:
                                    primary.amountCents < 0 ? friend.userId : actorUserId,
                                  toName:
                                    primary.amountCents < 0 ? friend.displayName : "You",
                                  currency: primary.currency,
                                  amountCents: Math.abs(primary.amountCents),
                                })
                              }
                              className="rounded-full bg-[#1CC29F]/15 px-3 py-1 text-xs font-bold text-[#149A7E] transition hover:bg-[#1CC29F] hover:text-white dark:text-[#1CC29F]"
                            >
                              Settle
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </motion.div>
          )}

          {/* ── ACTIVITY TAB ────────────────────────────────────────── */}
          {activeTab === "activity" && (
            <motion.div
              key="activity-tab"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              className="divide-y overflow-hidden rounded-2xl border bg-card"
            >
              {(activityQuery.data ?? []).length === 0 ? (
                <div className="p-10 text-center text-sm text-muted-foreground">
                  No activity yet. Expenses, settlements, and comments appear here in real time.
                </div>
              ) : (
                (activityQuery.data ?? []).map((item, idx) => (
                  <motion.div
                    key={item.id}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: Math.min(idx * 0.025, 0.25) }}
                    className="flex items-center justify-between gap-3 px-4 py-3.5"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold">{item.title}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {item.subtitle} · {new Date(item.createdAt).toLocaleDateString()}
                      </p>
                    </div>
                    {item.amountCents !== null && item.currency && (
                      <span
                        className={cn(
                          "shrink-0 text-sm font-bold tabular-nums",
                          item.kind === "settlement" ? "text-[#1CC29F]" : "text-foreground",
                        )}
                      >
                        {formatCents(item.amountCents, item.currency)}
                      </span>
                    )}
                  </motion.div>
                ))
              )}
            </motion.div>
          )}

          {/* ── RECURRING TAB ───────────────────────────────────────── */}
          {activeTab === "recurring" && (
            <motion.div
              key="recurring-tab"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              className="divide-y overflow-hidden rounded-2xl border bg-card"
            >
              {(recurringQuery.data ?? []).length === 0 ? (
                <div className="p-10 text-center text-sm text-muted-foreground">
                  No recurring expenses yet. Toggle <strong>Repeat this expense</strong> when
                  adding rent, Wi-Fi, or subscriptions.
                </div>
              ) : (
                (recurringQuery.data ?? []).map((rule) => (
                  <div
                    key={rule.id}
                    className="flex items-center justify-between gap-3 px-4 py-3.5"
                  >
                    <div>
                      <p className="text-sm font-bold">{rule.description}</p>
                      <p className="text-xs capitalize text-muted-foreground">
                        {rule.cadence} · next on {rule.nextRunDate}
                      </p>
                    </div>
                    <span className="text-sm font-bold tabular-nums text-[#1CC29F]">
                      {formatCents(rule.amountCents, rule.currency)}
                    </span>
                  </div>
                ))
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Mobile Floating + Add Expense FAB (Splitwise signature) */}
        <motion.button
          type="button"
          whileTap={{ scale: 0.9 }}
          onClick={() => setAddExpenseOpen(true)}
          aria-label="Add expense"
          className="fixed bottom-[calc(env(safe-area-inset-bottom)+4.5rem)] right-5 z-30 flex h-14 w-14 items-center justify-center rounded-full bg-[#1CC29F] text-white shadow-xl shadow-[#1CC29F]/35 md:hidden"
        >
          <Plus className="h-7 w-7 stroke-[2.5]" />
        </motion.button>

        {/* Undo / Confirmation Toast */}
        <AnimatePresence>
          {toast && (
            <motion.div
              initial={{ opacity: 0, y: 20, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 20, scale: 0.95 }}
              className="fixed bottom-20 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-full bg-foreground px-4 py-2.5 text-xs font-semibold text-background shadow-xl md:bottom-6"
            >
              <Check className="h-4 w-4 text-[#1CC29F]" />
              <span>{toast.text}</span>
              {toast.undoExpenseId && (
                <button
                  type="button"
                  onClick={() => handleRestoreExpense(toast.undoExpenseId!)}
                  className="ml-1 rounded-full bg-[#1CC29F] px-2.5 py-0.5 text-[11px] font-bold text-white"
                >
                  Undo
                </button>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Sheets & Drawers */}
        <AddExpenseSheet
          open={addExpenseOpen}
          onClose={() => setAddExpenseOpen(false)}
          groups={groups}
          defaultGroupId={selectedGroupId}
          actorUserId={actorUserId}
          actorName={actorName}
          allParticipants={allParticipants}
          onSubmit={handleCreateExpense}
        />

        <SettleUpSheet
          prefill={settlePrefill}
          onClose={() => setSettlePrefill(null)}
          onConfirm={handleSettleUp}
        />

        <CreateGroupSheet
          open={createGroupOpen}
          onClose={() => setCreateGroupOpen(false)}
          onSubmit={handleCreateGroup}
        />

        <ExpenseDetailDrawer
          expense={detailExpense}
          memberNames={memberNames}
          comments={commentsQuery.data ?? []}
          loadingComments={commentsQuery.loading}
          onClose={() => setDetailExpense(null)}
          onAddComment={handleAddComment}
          onDeleteExpense={handleDeleteExpense}
        />
      </div>
    </LazyMotion>
  );
}
