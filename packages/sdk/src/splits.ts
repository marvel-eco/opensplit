import type {
  ConfirmSplitPaymentRequestResponse,
  CreateSplitPaymentRequestRequest,
  ListSplitPaymentRequestsResponse,
  PublicSplitPaymentRequest,
  SplitPaymentRequestResponse,
  SplitPaymentRequestSumsResponse,
  SaveSplitBillRequest,
  SplitBillResponse,
  ListSplitBillsResponse,
  SplitBillImageResponse,
  SplitBillUsageResponse,
  DeleteSplitBudgetResponse,
  ListSplitBudgetsResponse,
  SetSplitBudgetRequest,
  SetSplitBillSettingsRequest,
  SplitBudgetCategory,
  SplitBudgetResponse,
  SplitBillSettingsResponse,
  DeleteSplitBillResponse,
  SplitExpenseReceiptResponse,
  SplitBillStatus,
  SplitScanRequest,
  SplitScanResponse,
  ListSplitNotificationsResponse,
  MarkSplitNotificationsReadRequest,
  MarkSplitNotificationsReadResponse,
  SplitNotificationPreferences,
  SplitNotificationPreferencesResponse,
  SendSplitReminderRequest,
  SendSplitReminderResponse,
  ListSplitEventsResponse,
  CreateSplitEventRequest,
  UpdateSplitEventRequest,
  SplitEvent,
  ListSplitPaymentHandlesResponse,
  SplitPaymentHandle,
  JoinSplitInviteRequest,
  SplitInvitePreview,
  SplitPersonInvite,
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
  RecurringCadence,
  CreateSplitCommentRequest,
  CreateSplitExpenseRequest,
  CreateSplitGroupRequest,
  CreateSplitSettlementRequest,
  GroupBalancesResponse,
  ListSplitActivityResponse,
  ListSplitCommentsResponse,
  ListSplitExpensesResponse,
  SplitExpenseFilters,
  SplitInsightsQuery,
  SplitInsightsResponse,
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
  GetSplitPhoneResponse,
  MatchSplitContactsRequest,
  MatchSplitContactsResponse,
  SplitPhoneNumber,
  StartSplitPhoneVerificationRequest,
  StartSplitPhoneVerificationResponse,
  UpdateSplitPhoneRequest,
  VerifySplitPhoneRequest,
  VerifySplitPhoneSmsRequest,
  BindSplitPersonPhoneRequest,
  BindSplitPersonPhoneResponse,
  LinkSplitPersonFriendRequest,
  ListSplitUnjoinedPeopleResponse,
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

  /** Your Personal space (a one-member group), made on first use. */
  ensurePersonal(orgId: string, opts: RequestOptions = {}): Promise<SplitGroupResponse> {
    return this.transport.request<SplitGroupResponse>(
      { method: "POST", path: `${this.base(orgId)}/personal` },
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
    query: { groupId?: string; friendId?: string; eventId?: string; limit?: number } & SplitExpenseFilters = {},
    opts: RequestOptions = {},
  ): Promise<ListSplitExpensesResponse> {
    const params = new URLSearchParams();
    if (query.groupId) params.set("groupId", query.groupId);
    if (query.friendId) params.set("friendId", query.friendId);
    if (query.eventId) params.set("eventId", query.eventId);
    if (query.limit) params.set("limit", String(query.limit));
    if (query.from) params.set("from", query.from);
    if (query.to) params.set("to", query.to);
    if (query.category) params.set("category", query.category);
    if (query.currency) params.set("currency", query.currency);
    if (query.title !== undefined) params.set("title", query.title);
    if (query.mine) params.set("mine", "1");
    if (query.personal === false) params.set("personal", "0");
    if (query.group) params.set("group", query.group);
    if (query.person) params.set("person", query.person);
    if (query.sort) params.set("sort", query.sort);
    const qs = params.toString();
    return this.transport.request<ListSplitExpensesResponse>(
      { method: "GET", path: `${this.base(orgId)}/expenses${qs ? `?${qs}` : ""}` },
      opts,
    );
  }

  /** CH-6: your share (or, CH-7, whole bills) added up on the server, over every expense you can see. */
  getInsights(orgId: string, query: SplitInsightsQuery, opts: RequestOptions = {}): Promise<SplitInsightsResponse> {
    const params = new URLSearchParams({
      range: query.range,
      currency: query.currency,
      tz: String(query.tz),
      personal: query.personal ? "1" : "0",
    });
    if (query.groupId) params.set("group", query.groupId);
    if (query.category) params.set("category", query.category);
    if (query.basis) params.set("basis", query.basis);
    if (query.personId) params.set("person", query.personId);
    if (query.totals?.length) params.set("totals", query.totals.join(","));
    return this.transport.request<SplitInsightsResponse>(
      { method: "GET", path: `${this.base(orgId)}/insights?${params.toString()}` },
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
    opts: RequestOptions & { deleteReceipt?: boolean } = {},
  ): Promise<SplitExpenseResponse> {
    const { deleteReceipt, ...rest } = opts;
    const q = restore ? "?restore=1" : deleteReceipt ? "?receipt=delete" : "";
    return this.transport.request<SplitExpenseResponse>(
      {
        method: "DELETE",
        path: `${this.base(orgId)}/expenses/${encodeURIComponent(expenseId)}${q}`,
      },
      rest,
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

  /** Read a receipt or odometer photo with AI. Writes nothing. */
  scan(orgId: string, body: SplitScanRequest, opts: RequestOptions = {}): Promise<SplitScanResponse> {
    return this.transport.request<SplitScanResponse>(
      { method: "POST", path: `${this.base(orgId)}/scan`, body },
      opts,
    );
  }

  /** Save a scan (and its photo) as a bill to split later. */
  saveBill(orgId: string, body: SaveSplitBillRequest, opts: RequestOptions = {}): Promise<SplitBillResponse> {
    return this.transport.request<SplitBillResponse>({ method: "POST", path: `${this.base(orgId)}/bills`, body }, opts);
  }

  /** The caller's bills (across orgs), newest first, without images. Default status: all. */
  listBills(
    orgId: string,
    params: { status?: SplitBillStatus | "all" } = {},
    opts: RequestOptions = {},
  ): Promise<ListSplitBillsResponse> {
    const qs = params.status ? `?status=${encodeURIComponent(params.status)}` : "";
    return this.transport.request<ListSplitBillsResponse>({ method: "GET", path: `${this.base(orgId)}/bills${qs}` }, opts);
  }

  /** Receipt storage the caller uses, of their allowance (250 MB). */
  getBillUsage(orgId: string, opts: RequestOptions = {}): Promise<SplitBillUsageResponse> {
    return this.transport.request<SplitBillUsageResponse>({ method: "GET", path: `${this.base(orgId)}/bills/usage` }, opts);
  }

  /** RS-5: turn the 90-day expiry of unsplit bills on or off for the caller. */
  setBillSettings(orgId: string, body: SetSplitBillSettingsRequest, opts: RequestOptions = {}): Promise<SplitBillSettingsResponse> {
    return this.transport.request<SplitBillSettingsResponse>(
      { method: "PUT", path: `${this.base(orgId)}/bills/settings`, body },
      opts,
    );
  }

  /** BG-2: the caller's monthly budgets, in every currency. */
  listBudgets(orgId: string, opts: RequestOptions = {}): Promise<ListSplitBudgetsResponse> {
    return this.transport.request<ListSplitBudgetsResponse>({ method: "GET", path: `${this.base(orgId)}/budgets` }, opts);
  }

  /** BG-2: set the caller's monthly budget for one category (or "all") in one currency. */
  setBudget(orgId: string, body: SetSplitBudgetRequest, opts: RequestOptions = {}): Promise<SplitBudgetResponse> {
    return this.transport.request<SplitBudgetResponse>({ method: "PUT", path: `${this.base(orgId)}/budgets`, body }, opts);
  }

  /** BG-2: remove one of the caller's budgets. */
  deleteBudget(
    orgId: string,
    params: { category: SplitBudgetCategory; currency: string },
    opts: RequestOptions = {},
  ): Promise<DeleteSplitBudgetResponse> {
    const qs = `?category=${encodeURIComponent(params.category)}&currency=${encodeURIComponent(params.currency)}`;
    return this.transport.request<DeleteSplitBudgetResponse>({ method: "DELETE", path: `${this.base(orgId)}/budgets${qs}` }, opts);
  }

  getBillImage(orgId: string, billId: string, opts: RequestOptions = {}): Promise<SplitBillImageResponse> {
    return this.transport.request<SplitBillImageResponse>(
      { method: "GET", path: `${this.base(orgId)}/bills/${encodeURIComponent(billId)}/image` },
      opts,
    );
  }

  /** Link a bill to an expense (→ used), or null to unlink (→ pending). */
  linkBill(orgId: string, billId: string, expenseId: string | null, opts: RequestOptions = {}): Promise<SplitBillResponse> {
    return this.transport.request<SplitBillResponse>(
      { method: "PATCH", path: `${this.base(orgId)}/bills/${encodeURIComponent(billId)}`, body: { expenseId } },
      opts,
    );
  }

  deleteBill(orgId: string, billId: string, opts: RequestOptions = {}): Promise<DeleteSplitBillResponse> {
    return this.transport.request<DeleteSplitBillResponse>(
      { method: "DELETE", path: `${this.base(orgId)}/bills/${encodeURIComponent(billId)}` },
      opts,
    );
  }

  /** The bill linked to an expense, with its image; for anyone involved in the expense. */
  getExpenseReceipt(orgId: string, expenseId: string, opts: RequestOptions = {}): Promise<SplitExpenseReceiptResponse> {
    return this.transport.request<SplitExpenseReceiptResponse>(
      { method: "GET", path: `${this.base(orgId)}/expenses/${encodeURIComponent(expenseId)}/receipt` },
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
    body: { active?: boolean; nextRunDate?: string; cadence?: RecurringCadence },
    opts: RequestOptions = {},
  ): Promise<SplitRecurringRuleResponse> {
    return this.transport.request<SplitRecurringRuleResponse>(
      { method: "PATCH", path: `${this.base(orgId)}/recurring/${encodeURIComponent(ruleId)}`, body },
      opts,
    );
  }

  /** Delete a recurring rule. Expenses it already added stay. */
  deleteRecurring(orgId: string, ruleId: string, opts: RequestOptions = {}): Promise<{ deleted: boolean }> {
    return this.transport.request<{ deleted: boolean }>(
      { method: "DELETE", path: `${this.base(orgId)}/recurring/${encodeURIComponent(ruleId)}` },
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

  /** Whether you are a product admin (ADMIN_EMAILS); rejects with 404 if not. */
  adminMe(orgId: string, opts: RequestOptions = {}): Promise<{ admin: boolean }> {
    return this.transport.request<{ admin: boolean }>({ method: "GET", path: `${this.base(orgId)}/admin/me` }, opts);
  }

  /** Product usage across every account. Admins only. */
  adminAnalytics(orgId: string, days = 30, opts: RequestOptions = {}): Promise<SplitAdminAnalytics> {
    return this.transport.request<SplitAdminAnalytics>(
      { method: "GET", path: `${this.base(orgId)}/admin/analytics?days=${days}` },
      opts,
    );
  }

  /** The key to subscribe this browser to push with; null when push isn't set up. */
  getPushKey(orgId: string, opts: RequestOptions = {}): Promise<{ publicKey: string | null }> {
    return this.transport.request<{ publicKey: string | null }>({ method: "GET", path: `${this.base(orgId)}/push/key` }, opts);
  }

  /** Turn push on for this browser (a PushSubscription's JSON). */
  savePushSubscription(
    orgId: string,
    sub: { endpoint: string; keys: { p256dh: string; auth: string } },
    opts: RequestOptions = {},
  ): Promise<{ subscribed: boolean }> {
    return this.transport.request<{ subscribed: boolean }>(
      { method: "POST", path: `${this.base(orgId)}/push/subscriptions`, body: sub },
      opts,
    );
  }

  /** Turn push off for this browser. */
  deletePushSubscription(orgId: string, endpoint: string, opts: RequestOptions = {}): Promise<{ subscribed: boolean }> {
    return this.transport.request<{ subscribed: boolean }>(
      { method: "DELETE", path: `${this.base(orgId)}/push/subscriptions`, body: { endpoint } },
      opts,
    );
  }

  /**
   * Register this phone app's FCM token for whoever is signed in (MB-5).
   * `push` is false while the server has no Firebase account set up.
   */
  saveNativePushToken(
    orgId: string,
    body: { token: string; platform: "ios" | "android" },
    opts: RequestOptions = {},
  ): Promise<{ registered: boolean; push: boolean }> {
    return this.transport.request<{ registered: boolean; push: boolean }>(
      { method: "POST", path: `${this.base(orgId)}/push/native`, body },
      opts,
    );
  }

  /** Stop pushing to this phone app (sign-out). */
  deleteNativePushToken(orgId: string, token: string, opts: RequestOptions = {}): Promise<{ registered: boolean }> {
    return this.transport.request<{ registered: boolean }>(
      { method: "DELETE", path: `${this.base(orgId)}/push/native`, body: { token } },
      opts,
    );
  }

  /** MB-11: your phone number, and whether numbers can be verified on this server. */
  getPhone(orgId: string, opts: RequestOptions = {}): Promise<GetSplitPhoneResponse> {
    return this.transport.request<GetSplitPhoneResponse>({ method: "GET", path: `${this.base(orgId)}/phone` }, opts);
  }

  /** Send a verification code over WhatsApp to the number being added. */
  startPhoneVerification(
    orgId: string,
    body: StartSplitPhoneVerificationRequest,
    opts: RequestOptions = {},
  ): Promise<StartSplitPhoneVerificationResponse> {
    return this.transport.request<StartSplitPhoneVerificationResponse>(
      { method: "POST", path: `${this.base(orgId)}/phone/start`, body },
      opts,
    );
  }

  /** Type the code back: the number becomes yours. */
  verifyPhone(orgId: string, body: VerifySplitPhoneRequest, opts: RequestOptions = {}): Promise<{ phone: SplitPhoneNumber | null }> {
    return this.transport.request<{ phone: SplitPhoneNumber | null }>(
      { method: "POST", path: `${this.base(orgId)}/phone/verify`, body },
      opts,
    );
  }

  /** MB-14: hand over a Firebase phone sign-in's ID token; its number becomes yours. */
  verifyPhoneSms(orgId: string, body: VerifySplitPhoneSmsRequest, opts: RequestOptions = {}): Promise<{ phone: SplitPhoneNumber | null }> {
    return this.transport.request<{ phone: SplitPhoneNumber | null }>(
      { method: "POST", path: `${this.base(orgId)}/phone/verify-sms`, body },
      opts,
    );
  }

  /** Turn "Let friends find me by this number" on or off. */
  updatePhone(orgId: string, body: UpdateSplitPhoneRequest, opts: RequestOptions = {}): Promise<{ phone: SplitPhoneNumber | null }> {
    return this.transport.request<{ phone: SplitPhoneNumber | null }>({ method: "PATCH", path: `${this.base(orgId)}/phone`, body }, opts);
  }

  /** MB-12: which of these contact-number hashes belong to people on SplitEco. */
  matchContacts(orgId: string, body: MatchSplitContactsRequest, opts: RequestOptions = {}): Promise<MatchSplitContactsResponse> {
    return this.transport.request<MatchSplitContactsResponse>({ method: "POST", path: `${this.base(orgId)}/contacts/match`, body }, opts);
  }

  deletePhone(orgId: string, opts: RequestOptions = {}): Promise<{ phone: null }> {
    return this.transport.request<{ phone: null }>({ method: "DELETE", path: `${this.base(orgId)}/phone` }, opts);
  }

  /** Send yourself a test push on every device you turned it on in. */
  sendTestPush(orgId: string, opts: RequestOptions = {}): Promise<{ sent: number }> {
    return this.transport.request<{ sent: number }>({ method: "POST", path: `${this.base(orgId)}/push/test` }, opts);
  }

  /** A personal invite link for someone in the group who hasn't joined: opening it joins as them. */
  createPersonInvite(
    orgId: string,
    groupId: string,
    userId: string,
    opts: RequestOptions = {},
  ): Promise<{ invite: SplitPersonInvite }> {
    return this.transport.request<{ invite: SplitPersonInvite }>(
      {
        method: "POST",
        path: `${this.base(orgId)}/groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(userId)}/invite`,
      },
      opts,
    );
  }

  /** Before deleting your account: remove what is only yours; your name leaves groups. */
  forgetAccount(orgId: string, opts: RequestOptions = {}): Promise<{ forgotten: boolean }> {
    return this.transport.request<{ forgotten: boolean }>({ method: "POST", path: `${this.base(orgId)}/account/forget` }, opts);
  }

  /** New invite code for a group; the old link and code stop working. */
  resetInviteCode(orgId: string, groupId: string, opts: RequestOptions = {}): Promise<SplitGroupResponse> {
    return this.transport.request<SplitGroupResponse>(
      { method: "POST", path: `${this.base(orgId)}/groups/${encodeURIComponent(groupId)}/invite-code` },
      opts,
    );
  }

  /** Already in a group: say you are one of its placeholder people. */
  /** PS-9: who in a group has no account yet, and any number waiting for them. */
  listUnjoinedPeople(orgId: string, groupId: string, opts: RequestOptions = {}): Promise<ListSplitUnjoinedPeopleResponse> {
    return this.transport.request<ListSplitUnjoinedPeopleResponse>(
      { method: "GET", path: `${this.base(orgId)}/groups/${encodeURIComponent(groupId)}/people` },
      opts,
    );
  }

  /** PS-9: a friend with an account becomes this person. */
  linkPersonToFriend(orgId: string, groupId: string, personId: string, body: LinkSplitPersonFriendRequest, opts: RequestOptions = {}): Promise<{ userId: string }> {
    return this.transport.request<{ userId: string }>(
      { method: "POST", path: `${this.base(orgId)}/groups/${encodeURIComponent(groupId)}/people/${encodeURIComponent(personId)}/friend`, body },
      opts,
    );
  }

  /** PS-9: whoever verifies this number becomes this person (now, if someone already has). */
  bindPersonPhone(orgId: string, groupId: string, personId: string, body: BindSplitPersonPhoneRequest, opts: RequestOptions = {}): Promise<BindSplitPersonPhoneResponse> {
    return this.transport.request<BindSplitPersonPhoneResponse>(
      { method: "PUT", path: `${this.base(orgId)}/groups/${encodeURIComponent(groupId)}/people/${encodeURIComponent(personId)}/phone`, body },
      opts,
    );
  }

  unbindPersonPhone(orgId: string, groupId: string, personId: string, opts: RequestOptions = {}): Promise<{ phone: null }> {
    return this.transport.request<{ phone: null }>(
      { method: "DELETE", path: `${this.base(orgId)}/groups/${encodeURIComponent(groupId)}/people/${encodeURIComponent(personId)}/phone` },
      opts,
    );
  }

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

  listEvents(orgId: string, groupId: string, opts: RequestOptions = {}): Promise<ListSplitEventsResponse> {
    return this.transport.request<ListSplitEventsResponse>(
      { method: "GET", path: `${this.base(orgId)}/groups/${encodeURIComponent(groupId)}/events` },
      opts,
    );
  }

  createEvent(orgId: string, groupId: string, body: CreateSplitEventRequest, opts: RequestOptions = {}): Promise<{ event: SplitEvent }> {
    return this.transport.request<{ event: SplitEvent }>(
      { method: "POST", path: `${this.base(orgId)}/groups/${encodeURIComponent(groupId)}/events`, body },
      opts,
    );
  }

  updateEvent(orgId: string, eventId: string, body: UpdateSplitEventRequest, opts: RequestOptions = {}): Promise<{ event: SplitEvent }> {
    return this.transport.request<{ event: SplitEvent }>(
      { method: "PATCH", path: `${this.base(orgId)}/events/${encodeURIComponent(eventId)}`, body },
      opts,
    );
  }

  /** Deletes the event; its expenses stay in the group, untagged. */
  deleteEvent(orgId: string, eventId: string, opts: RequestOptions = {}): Promise<{ deleted: true }> {
    return this.transport.request<{ deleted: true }>(
      { method: "DELETE", path: `${this.base(orgId)}/events/${encodeURIComponent(eventId)}` },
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
  /** Remove notifications: by id (a swipe), every read one, or all. */
  clearNotifications(
    orgId: string,
    body: { ids?: string[]; read?: boolean; all?: boolean },
    opts: RequestOptions = {},
  ): Promise<MarkSplitNotificationsReadResponse> {
    return this.transport.request<MarkSplitNotificationsReadResponse>(
      { method: "POST", path: `${this.base(orgId)}/notifications/clear`, body },
      opts,
    );
  }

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

  // ── Payment requests for people without an account ──

  /** The open cards you shared. */
  listPaymentRequests(orgId: string, opts: RequestOptions = {}): Promise<ListSplitPaymentRequestsResponse> {
    return this.transport.request<ListSplitPaymentRequestsResponse>({ method: "GET", path: `${this.base(orgId)}/payment-requests` }, opts);
  }

  /** What a card for this person would say, one sum per currency that isn't settled. */
  paymentRequestSums(orgId: string, personUserId: string, opts: RequestOptions = {}): Promise<SplitPaymentRequestSumsResponse> {
    return this.transport.request<SplitPaymentRequestSumsResponse>(
      { method: "GET", path: `${this.base(orgId)}/payment-requests/sums?person=${encodeURIComponent(personUserId)}` },
      opts,
    );
  }

  /** Share a card. Again with the same person and currency: the same link, with the new amount. */
  createPaymentRequest(orgId: string, body: CreateSplitPaymentRequestRequest, opts: RequestOptions = {}): Promise<SplitPaymentRequestResponse> {
    return this.transport.request<SplitPaymentRequestResponse>(
      { method: "POST", path: `${this.base(orgId)}/payment-requests`, body },
      opts,
    );
  }

  /** The link stops working. */
  cancelPaymentRequest(orgId: string, id: string, opts: RequestOptions = {}): Promise<SplitPaymentRequestResponse> {
    return this.transport.request<SplitPaymentRequestResponse>(
      { method: "DELETE", path: `${this.base(orgId)}/payment-requests/${encodeURIComponent(id)}` },
      opts,
    );
  }

  /** "Yes, it came": records the payment they said they made. Safe to repeat. */
  confirmPaymentRequest(orgId: string, id: string, opts: RequestOptions = {}): Promise<ConfirmSplitPaymentRequestResponse> {
    return this.transport.request<ConfirmSplitPaymentRequestResponse>(
      { method: "POST", path: `${this.base(orgId)}/payment-requests/${encodeURIComponent(id)}/confirm` },
      opts,
    );
  }

  /** "Not yet": the money they said they paid hasn't come. */
  paymentNotArrived(orgId: string, id: string, opts: RequestOptions = {}): Promise<SplitPaymentRequestResponse> {
    return this.transport.request<SplitPaymentRequestResponse>(
      { method: "POST", path: `${this.base(orgId)}/payment-requests/${encodeURIComponent(id)}/not-yet` },
      opts,
    );
  }

  /** The link page, without an account. Reading changes nothing. */
  readPayLink(code: string, opts: RequestOptions = {}): Promise<PublicSplitPaymentRequest> {
    return this.transport.request<PublicSplitPaymentRequest>({ method: "GET", path: `/v1/pay/${encodeURIComponent(code)}` }, opts);
  }

  /** The link page is on somebody's screen. */
  openPayLink(code: string, opts: RequestOptions = {}): Promise<{ opened: boolean }> {
    return this.transport.request<{ opened: boolean }>({ method: "POST", path: `/v1/pay/${encodeURIComponent(code)}/opened` }, opts);
  }

  /** The friend's answer: they paid (all of it, or `amountCents`), your money came, or it hasn't yet. */
  answerPayLink(
    code: string,
    answer: "paid" | "received" | "not-received",
    body: { amountCents?: number } = {},
    opts: RequestOptions = {},
  ): Promise<PublicSplitPaymentRequest> {
    return this.transport.request<PublicSplitPaymentRequest>(
      { method: "POST", path: `/v1/pay/${encodeURIComponent(code)}/${answer}`, body },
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

export interface SplitAdminAnalytics {
  generatedAt: string;
  days: number;
  totals: {
    users: number;
    groups: number;
    sharedGroups: number;
    expenses: number;
    settlements: number;
    scans: number;
    dau: number;
    wau: number;
    mau: number;
    newUsers: number;
    newExpenses: number;
  };
  volume: Array<{ currency: string; cents: number }>;
  daily: {
    days: string[];
    signups: number[];
    activeUsers: number[];
    expenses: number[];
    settlements: number[];
    scans: number[];
  };
  breakdowns: {
    currencies: Array<{ label: string; n: number }>;
    categories: Array<{ label: string; n: number }>;
    groupSizes: Array<{ label: string; n: number }>;
  };
  recentSignups: Array<{ email: string; createdAt: string; lastSeenAt: string | null }>;
  topUsers: Array<{ email: string; expenses: number }>;
}
