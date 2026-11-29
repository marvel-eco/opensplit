import type {
  ListSplitNotificationsResponse,
  MarkSplitNotificationsReadRequest,
  MarkSplitNotificationsReadResponse,
  SplitNotificationPreferences,
  SplitNotificationPreferencesResponse,
  SendSplitReminderRequest,
  SendSplitReminderResponse,
  ListSplitPaymentHandlesResponse,
  SplitPaymentHandle,
  JoinSplitInviteRequest,
  SplitInvitePreview,
  SplitwiseImportPreview,
  SplitwiseImportRequest,
  SplitwiseImportResult,
  ListSplitExpenseHistoryResponse,
  ListSplitSettlementCommentsResponse,
  SplitSettlementCommentResponse,
  CreateSplitFriendRequest,
  ListSplitFriendsResponse,
  SplitFriendResponse,
  AddGroupMemberRequest,
  CreateRecurringRuleRequest,
  CreateSplitCommentRequest,
  CreateSplitExpenseRequest,
  CreateSplitGroupRequest,
  CreateSplitSettlementRequest,
  GroupBalancesResponse,
  ListSplitActivityResponse,
  ListSplitCommentsResponse,
  ListSplitExpensesResponse,
  ListSplitGroupsResponse,
  ListSplitRecurringRulesResponse,
  ListSplitSettlementsResponse,
  OrgBalancesResponse,
  SplitCommentResponse,
  SplitExpenseResponse,
  SplitGroupResponse,
  SplitRecurringRuleResponse,
  SplitSettlementResponse,
  UpdateSplitExpenseRequest,
  UpdateSplitGroupRequest,
} from "@saas/contracts/splits";
import type { RequestOptions, Transport } from "./transport.js";

export class SplitsClient {
  constructor(private readonly transport: Transport) {}

  private base(orgId: string): string {
    return `/v1/organizations/${encodeURIComponent(orgId)}/splits`;
  }

  listGroups(orgId: string, opts: RequestOptions = {}): Promise<ListSplitGroupsResponse> {
    return this.transport.request<ListSplitGroupsResponse>(
      { method: "GET", path: `${this.base(orgId)}/groups` },
      opts,
    );
  }

  getGroup(orgId: string, groupId: string, opts: RequestOptions = {}): Promise<SplitGroupResponse> {
    return this.transport.request<SplitGroupResponse>(
      { method: "GET", path: `${this.base(orgId)}/groups/${encodeURIComponent(groupId)}` },
      opts,
    );
  }

  createGroup(
    orgId: string,
    body: CreateSplitGroupRequest,
    opts: RequestOptions = {},
  ): Promise<SplitGroupResponse> {
    return this.transport.request<SplitGroupResponse>(
      { method: "POST", path: `${this.base(orgId)}/groups`, body },
      opts,
    );
  }

  updateGroup(
    orgId: string,
    groupId: string,
    body: UpdateSplitGroupRequest,
    opts: RequestOptions = {},
  ): Promise<SplitGroupResponse> {
    return this.transport.request<SplitGroupResponse>(
      { method: "PATCH", path: `${this.base(orgId)}/groups/${encodeURIComponent(groupId)}`, body },
      opts,
    );
  }

  archiveGroup(
    orgId: string,
    groupId: string,
    opts: RequestOptions = {},
  ): Promise<SplitGroupResponse> {
    return this.transport.request<SplitGroupResponse>(
      { method: "DELETE", path: `${this.base(orgId)}/groups/${encodeURIComponent(groupId)}` },
      opts,
    );
  }

  addGroupMember(
    orgId: string,
    groupId: string,
    body: AddGroupMemberRequest,
    opts: RequestOptions = {},
  ): Promise<SplitGroupResponse> {
    return this.transport.request<SplitGroupResponse>(
      {
        method: "POST",
        path: `${this.base(orgId)}/groups/${encodeURIComponent(groupId)}/members`,
        body,
      },
      opts,
    );
  }

  /** Join with an invite code; pass claimUserId to join as one of the group's placeholder people. */
  joinInvite(
    orgId: string,
    inviteCode: string,
    claimUserId?: string | null,
    opts: RequestOptions = {},
  ): Promise<SplitGroupResponse> {
    const body: JoinSplitInviteRequest = claimUserId ? { claimUserId } : {};
    return this.transport.request<SplitGroupResponse>(
      {
        method: "POST",
        path: `${this.base(orgId)}/invites/${encodeURIComponent(inviteCode)}/join`,
        body,
      },
      opts,
    );
  }

  listExpenses(
    orgId: string,
    query: { groupId?: string; friendId?: string; limit?: number } = {},
    opts: RequestOptions = {},
  ): Promise<ListSplitExpensesResponse> {
    const params = new URLSearchParams();
    if (query.groupId) params.set("groupId", query.groupId);
    if (query.friendId) params.set("friendId", query.friendId);
    if (query.limit) params.set("limit", String(query.limit));
    const qs = params.toString();
    return this.transport.request<ListSplitExpensesResponse>(
      { method: "GET", path: `${this.base(orgId)}/expenses${qs ? `?${qs}` : ""}` },
      opts,
    );
  }

  getExpense(
    orgId: string,
    expenseId: string,
    opts: RequestOptions = {},
  ): Promise<SplitExpenseResponse> {
    return this.transport.request<SplitExpenseResponse>(
      { method: "GET", path: `${this.base(orgId)}/expenses/${encodeURIComponent(expenseId)}` },
      opts,
    );
  }

  createExpense(
    orgId: string,
    body: CreateSplitExpenseRequest,
    opts: RequestOptions = {},
  ): Promise<SplitExpenseResponse> {
    return this.transport.request<SplitExpenseResponse>(
      { method: "POST", path: `${this.base(orgId)}/expenses`, body },
      opts,
    );
  }

  updateExpense(
    orgId: string,
    expenseId: string,
    body: UpdateSplitExpenseRequest,
    opts: RequestOptions = {},
  ): Promise<SplitExpenseResponse> {
    return this.transport.request<SplitExpenseResponse>(
      {
        method: "PATCH",
        path: `${this.base(orgId)}/expenses/${encodeURIComponent(expenseId)}`,
        body,
      },
      opts,
    );
  }

  deleteExpense(
    orgId: string,
    expenseId: string,
    restore = false,
    opts: RequestOptions = {},
  ): Promise<SplitExpenseResponse> {
    return this.transport.request<SplitExpenseResponse>(
      {
        method: "DELETE",
        path: `${this.base(orgId)}/expenses/${encodeURIComponent(expenseId)}${restore ? "?restore=1" : ""}`,
      },
      opts,
    );
  }

  listComments(
    orgId: string,
    expenseId: string,
    opts: RequestOptions = {},
  ): Promise<ListSplitCommentsResponse> {
    return this.transport.request<ListSplitCommentsResponse>(
      {
        method: "GET",
        path: `${this.base(orgId)}/expenses/${encodeURIComponent(expenseId)}/comments`,
      },
      opts,
    );
  }

  addComment(
    orgId: string,
    expenseId: string,
    body: CreateSplitCommentRequest,
    opts: RequestOptions = {},
  ): Promise<SplitCommentResponse> {
    return this.transport.request<SplitCommentResponse>(
      {
        method: "POST",
        path: `${this.base(orgId)}/expenses/${encodeURIComponent(expenseId)}/comments`,
        body,
      },
      opts,
    );
  }

  getBalances(orgId: string, opts: RequestOptions = {}): Promise<OrgBalancesResponse> {
    return this.transport.request<OrgBalancesResponse>(
      { method: "GET", path: `${this.base(orgId)}/balances` },
      opts,
    );
  }

  getGroupBalances(
    orgId: string,
    groupId: string,
    opts: RequestOptions = {},
  ): Promise<GroupBalancesResponse> {
    return this.transport.request<GroupBalancesResponse>(
      {
        method: "GET",
        path: `${this.base(orgId)}/groups/${encodeURIComponent(groupId)}/balances`,
      },
      opts,
    );
  }

  listSettlements(
    orgId: string,
    groupId?: string,
    opts: RequestOptions = {},
  ): Promise<ListSplitSettlementsResponse> {
    const qs = groupId ? `?groupId=${encodeURIComponent(groupId)}` : "";
    return this.transport.request<ListSplitSettlementsResponse>(
      { method: "GET", path: `${this.base(orgId)}/settlements${qs}` },
      opts,
    );
  }

  createSettlement(
    orgId: string,
    body: CreateSplitSettlementRequest,
    opts: RequestOptions = {},
  ): Promise<SplitSettlementResponse> {
    return this.transport.request<SplitSettlementResponse>(
      { method: "POST", path: `${this.base(orgId)}/settlements`, body },
      opts,
    );
  }

  /** Delete a payment, or pass restore=true to undo a delete. */
  deleteSettlement(
    orgId: string,
    settlementId: string,
    restore = false,
    opts: RequestOptions = {},
  ): Promise<{ deleted: boolean; id: string }> {
    const qs = restore ? "?restore=1" : "";
    return this.transport.request<{ deleted: boolean; id: string }>(
      { method: "DELETE", path: `${this.base(orgId)}/settlements/${encodeURIComponent(settlementId)}${qs}` },
      opts,
    );
  }

  listActivity(orgId: string, opts: RequestOptions = {}): Promise<ListSplitActivityResponse> {
    return this.transport.request<ListSplitActivityResponse>(
      { method: "GET", path: `${this.base(orgId)}/activity` },
      opts,
    );
  }

  listRecurring(
    orgId: string,
    opts: RequestOptions = {},
  ): Promise<ListSplitRecurringRulesResponse> {
    return this.transport.request<ListSplitRecurringRulesResponse>(
      { method: "GET", path: `${this.base(orgId)}/recurring` },
      opts,
    );
  }

  createRecurring(
    orgId: string,
    body: CreateRecurringRuleRequest,
    opts: RequestOptions = {},
  ): Promise<SplitRecurringRuleResponse> {
    return this.transport.request<SplitRecurringRuleResponse>(
      { method: "POST", path: `${this.base(orgId)}/recurring`, body },
      opts,
    );
  }

  /** Pause / resume a recurring rule, or move its next run date. */
  updateRecurring(
    orgId: string,
    ruleId: string,
    body: { active?: boolean; nextRunDate?: string },
    opts: RequestOptions = {},
  ): Promise<SplitRecurringRuleResponse> {
    return this.transport.request<SplitRecurringRuleResponse>(
      { method: "PATCH", path: `${this.base(orgId)}/recurring/${encodeURIComponent(ruleId)}`, body },
      opts,
    );
  }

  /** Remove someone from a group, or leave it (pass your own user id). 409 while they have a balance. */
  removeGroupMember(
    orgId: string,
    groupId: string,
    userId: string,
    opts: RequestOptions = {},
  ): Promise<SplitGroupResponse> {
    return this.transport.request<SplitGroupResponse>(
      {
        method: "DELETE",
        path: `${this.base(orgId)}/groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(userId)}`,
      },
      opts,
    );
  }

  listFriends(orgId: string, opts: RequestOptions = {}): Promise<ListSplitFriendsResponse> {
    return this.transport.request<ListSplitFriendsResponse>(
      { method: "GET", path: `${this.base(orgId)}/friends` },
      opts,
    );
  }

  addFriend(
    orgId: string,
    body: CreateSplitFriendRequest,
    opts: RequestOptions = {},
  ): Promise<SplitFriendResponse> {
    return this.transport.request<SplitFriendResponse>(
      { method: "POST", path: `${this.base(orgId)}/friends`, body },
      opts,
    );
  }

  /** Remove a standalone friend. 409 while you still have a balance with them. */
  removeFriend(
    orgId: string,
    userId: string,
    opts: RequestOptions = {},
  ): Promise<{ deleted: boolean; userId: string }> {
    return this.transport.request<{ deleted: boolean; userId: string }>(
      { method: "DELETE", path: `${this.base(orgId)}/friends/${encodeURIComponent(userId)}` },
      opts,
    );
  }

  listSettlementComments(
    orgId: string,
    settlementId: string,
    opts: RequestOptions = {},
  ): Promise<ListSplitSettlementCommentsResponse> {
    return this.transport.request<ListSplitSettlementCommentsResponse>(
      { method: "GET", path: `${this.base(orgId)}/settlements/${encodeURIComponent(settlementId)}/comments` },
      opts,
    );
  }

  addSettlementComment(
    orgId: string,
    settlementId: string,
    body: CreateSplitCommentRequest,
    opts: RequestOptions = {},
  ): Promise<SplitSettlementCommentResponse> {
    return this.transport.request<SplitSettlementCommentResponse>(
      { method: "POST", path: `${this.base(orgId)}/settlements/${encodeURIComponent(settlementId)}/comments`, body },
      opts,
    );
  }

  listExpenseHistory(
    orgId: string,
    expenseId: string,
    opts: RequestOptions = {},
  ): Promise<ListSplitExpenseHistoryResponse> {
    return this.transport.request<ListSplitExpenseHistoryResponse>(
      { method: "GET", path: `${this.base(orgId)}/expenses/${encodeURIComponent(expenseId)}/history` },
      opts,
    );
  }

  /** Preview a Splitwise CSV export without writing anything. */
  previewSplitwiseImport(
    orgId: string,
    csv: string,
    opts: RequestOptions = {},
  ): Promise<{ preview: SplitwiseImportPreview }> {
    return this.transport.request<{ preview: SplitwiseImportPreview }>(
      { method: "POST", path: `${this.base(orgId)}/import/splitwise`, body: { csv, dryRun: true } },
      opts,
    );
  }

  /** Import a Splitwise CSV export as a new group. */
  importSplitwise(
    orgId: string,
    body: Omit<SplitwiseImportRequest, "dryRun">,
    opts: RequestOptions = {},
  ): Promise<SplitwiseImportResult> {
    return this.transport.request<SplitwiseImportResult>(
      { method: "POST", path: `${this.base(orgId)}/import/splitwise`, body },
      opts,
    );
  }

  /** Group name and the people you could be, before joining with an invite code. */
  previewInvite(orgId: string, inviteCode: string, opts: RequestOptions = {}): Promise<SplitInvitePreview> {
    return this.transport.request<SplitInvitePreview>(
      { method: "GET", path: `${this.base(orgId)}/invites/${encodeURIComponent(inviteCode)}` },
      opts,
    );
  }

  /** Already in a group: say you are one of its placeholder people. */
  claimGroupMember(
    orgId: string,
    groupId: string,
    claimUserId: string,
    opts: RequestOptions = {},
  ): Promise<SplitGroupResponse> {
    return this.transport.request<SplitGroupResponse>(
      { method: "POST", path: `${this.base(orgId)}/groups/${encodeURIComponent(groupId)}/claim`, body: { claimUserId } },
      opts,
    );
  }

  /** Everyone's UPI IDs in this workspace. */
  listPaymentHandles(orgId: string, opts: RequestOptions = {}): Promise<ListSplitPaymentHandlesResponse> {
    return this.transport.request<ListSplitPaymentHandlesResponse>(
      { method: "GET", path: `${this.base(orgId)}/payment-handles` },
      opts,
    );
  }

  /** Set your UPI ID (or a friend-without-account's); null removes it. */
  setPaymentHandle(
    orgId: string,
    userId: string,
    upiId: string | null,
    opts: RequestOptions = {},
  ): Promise<{ handle: SplitPaymentHandle | null }> {
    return this.transport.request<{ handle: SplitPaymentHandle | null }>(
      { method: "PUT", path: `${this.base(orgId)}/payment-handles/${encodeURIComponent(userId)}`, body: { upiId } },
      opts,
    );
  }

  /** The caller's inbox across every org, newest first. */
  listNotifications(
    orgId: string,
    query: { limit?: number; cursor?: string } = {},
    opts: RequestOptions = {},
  ): Promise<ListSplitNotificationsResponse> {
    const params = new URLSearchParams();
    if (query.limit) params.set("limit", String(query.limit));
    if (query.cursor) params.set("cursor", query.cursor);
    const qs = params.toString();
    return this.transport.request<ListSplitNotificationsResponse>(
      { method: "GET", path: `${this.base(orgId)}/notifications${qs ? `?${qs}` : ""}` },
      opts,
    );
  }

  /** Mark some (ids) or all of the caller's notifications read. */
  markNotificationsRead(
    orgId: string,
    body: MarkSplitNotificationsReadRequest,
    opts: RequestOptions = {},
  ): Promise<MarkSplitNotificationsReadResponse> {
    return this.transport.request<MarkSplitNotificationsReadResponse>(
      { method: "POST", path: `${this.base(orgId)}/notifications/read`, body },
      opts,
    );
  }

  getNotificationPreferences(orgId: string, opts: RequestOptions = {}): Promise<SplitNotificationPreferencesResponse> {
    return this.transport.request<SplitNotificationPreferencesResponse>(
      { method: "GET", path: `${this.base(orgId)}/notification-preferences` },
      opts,
    );
  }

  /** Change some preferences; answers with the full set. */
  setNotificationPreferences(
    orgId: string,
    preferences: Partial<SplitNotificationPreferences>,
    opts: RequestOptions = {},
  ): Promise<SplitNotificationPreferencesResponse> {
    return this.transport.request<SplitNotificationPreferencesResponse>(
      { method: "PUT", path: `${this.base(orgId)}/notification-preferences`, body: { preferences } },
      opts,
    );
  }

  /** Nudge someone about money they owe you. */
  sendReminder(orgId: string, body: SendSplitReminderRequest, opts: RequestOptions = {}): Promise<SendSplitReminderResponse> {
    return this.transport.request<SendSplitReminderResponse>(
      { method: "POST", path: `${this.base(orgId)}/reminders`, body },
      opts,
    );
  }
}
