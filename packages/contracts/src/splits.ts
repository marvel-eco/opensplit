/** "personal" is the one-member space for spending shared with nobody. */
export type SplitGroupType = "home" | "trip" | "couple" | "other" | "personal";

export type SplitExpenseCategory =
  | "food"
  | "transport"
  | "lodging"
  | "utilities"
  | "entertainment"
  | "groceries"
  | "general";

export type SplitMethod = "equal" | "exact" | "percentage" | "shares" | "itemized";

/** An `open` expense is editable collaboratively and excluded from balances until `finalized`. */
export type SplitExpenseStatus = "open" | "finalized";

export interface SplitDraftItemShare {
  mode: "portion" | "pct" | "exact";
  value: number;
}

export interface SplitDraftBillItem {
  key: string;
  name: string;
  qtyText: string;
  unitText: string;
  totalText: string;
  shares: Record<string, SplitDraftItemShare>;
}

export interface SplitDraftBillAdjustment {
  key: string;
  kind: "tax" | "service" | "discount";
  label: string;
  mode: "pct" | "amount";
  valueText: string;
}

/** Full split-options state preserved on an unfinished Open split across saves and group members. */
export interface SplitDraftState {
  uiMethod: "equal" | "exact" | "percentage" | "shares" | "adjust" | "items";
  selectedIds: string[];
  exactMap: Record<string, string>;
  pctMap: Record<string, string>;
  sharesMap: Record<string, string>;
  adjMap: Record<string, string>;
  billItems: SplitDraftBillItem[];
  billAdjs: SplitDraftBillAdjustment[];
}

export type SettlementPaymentMethod = "cash" | "upi" | "venmo" | "bank" | "other";

export type RecurringCadence = "weekly" | "biweekly" | "monthly" | "yearly";

export interface SplitGroupMember {
  id: string;
  groupId: string;
  userId: string;
  displayName: string;
  email: string | null;
  avatarColor: string;
  /** The account's profile photo (uploaded, or from Google sign-in), if any. */
  avatarUrl?: string | null;
  role: "admin" | "member";
  joinedAt: string;
}

export interface SplitGroup {
  id: string;
  orgId: string;
  name: string;
  type: SplitGroupType;
  icon: string;
  defaultCurrency: string;
  simplifyDebts: boolean;
  inviteCode: string;
  createdBy: string;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  members: SplitGroupMember[];
}

export interface SplitExpensePayer {
  userId: string;
  paidCents: number;
}

export interface SplitExpenseShare {
  userId: string;
  owedCents: number;
  shareInput: string | null;
}

export interface SplitExpense {
  id: string;
  orgId: string;
  groupId: string | null;
  description: string;
  category: SplitExpenseCategory;
  currency: string;
  amountCents: number;
  splitMethod: SplitMethod;
  paidByUserId: string;
  expenseDate: string;
  notes: string | null;
  receiptUrl: string | null;
  recurringRuleId: string | null;
  /** The group event this expense is tagged with, if any. */
  eventId?: string | null;
  /** `open` splits are editable live and excluded from balances until `finalized`. */
  status?: SplitExpenseStatus;
  /** Full split-options draft preserved while `status === 'open'`; null once finalized. */
  draftState?: SplitDraftState | null;
  finalizedAt?: string | null;
  finalizedBy?: string | null;
  /**
   * HB-5: the partner app that posted it (its client id, e.g. `cookpool`), set
   * by the server from the token's partner client; null when made in SplitEco.
   * Kept through any later edit. Filter lists with `?source=<id>`.
   */
  source?: string | null;
  /** HB-5: the partner's own id for this expense (at most 200 characters); null otherwise. */
  sourceRef?: string | null;
  createdBy: string;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** Who last changed it (user id); null until first edited after HB-5. */
  updatedBy?: string | null;
  payers: SplitExpensePayer[];
  shares: SplitExpenseShare[];
  commentCount?: number;
}

export interface SplitSettlement {
  id: string;
  orgId: string;
  groupId: string | null;
  fromUserId: string;
  toUserId: string;
  currency: string;
  amountCents: number;
  paymentMethod: SettlementPaymentMethod;
  note: string | null;
  settledAt: string;
  createdBy: string;
}

export interface SplitComment {
  id: string;
  expenseId: string;
  authorUserId: string;
  authorName: string;
  body: string;
  createdAt: string;
}

export interface SplitRecurringRule {
  id: string;
  orgId: string;
  groupId: string | null;
  description: string;
  currency: string;
  amountCents: number;
  cadence: RecurringCadence;
  nextRunDate: string;
  active: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface CurrencyAmount {
  currency: string;
  amountCents: number;
}

export interface SimplifiedTransfer {
  fromUserId: string;
  toUserId: string;
  currency: string;
  amountCents: number;
}

export interface MemberBalance {
  userId: string;
  displayName: string;
  avatarColor: string;
  avatarUrl?: string | null;
  balances: CurrencyAmount[];
}

export interface GroupBalancesResponse {
  groupId: string;
  simplifyDebts: boolean;
  members: MemberBalance[];
  transfers: SimplifiedTransfer[];
  totalSpent: CurrencyAmount[];
}

export interface FriendSummary {
  userId: string;
  displayName: string;
  email: string | null;
  avatarColor: string;
  avatarUrl?: string | null;
  /** Positive means friend owes current actor; negative means actor owes friend. */
  netBalances: CurrencyAmount[];
  sharedGroupIds: string[];
}

export interface OrgBalancesResponse {
  actorUserId: string;
  /**
   * SV-1: what each person paid less their share, after payments, over
   * everything you can see; zero is left out. `friends` is the fewest payments
   * that settle these. Optional: a server from before it doesn't send it.
   */
  nets?: Array<CurrencyAmount & { userId: string }>;
  overallBalances: CurrencyAmount[];
  youOwe: CurrencyAmount[];
  youAreOwed: CurrencyAmount[];
  friends: FriendSummary[];
  groups: Array<{
    groupId: string;
    name: string;
    type: SplitGroupType;
    icon: string;
    defaultCurrency: string;
    memberCount: number;
    actorBalances: CurrencyAmount[];
    totalSpent: CurrencyAmount[];
  }>;
}

export interface SplitActivityItem {
  id: string;
  kind: "expense" | "settlement" | "comment";
  groupId: string | null;
  groupName: string | null;
  expenseId: string | null;
  title: string;
  subtitle: string;
  currency: string | null;
  amountCents: number | null;
  /** Who added it, who commented, or, for a payment, who paid (not who recorded it). */
  actorUserId: string;
  actorName: string;
  createdAt: string;
  // OL-18: what a row needs, so it never depends on the expense being loaded.
  // Optional: a server from before them doesn't send them.
  /** Expenses and comments: the expense's own name. */
  expenseTitle?: string;
  /** Expenses and comments: the expense's category. */
  category?: SplitExpenseCategory;
  /** Expenses: what you paid less your share. 0 on an open split, which counts in no balance yet. */
  myNetCents?: number;
  /** Payments: who paid and who received. */
  fromUserId?: string;
  fromName?: string;
  toUserId?: string;
  toName?: string;
}

export interface CreateSplitGroupRequest {
  name: string;
  type?: SplitGroupType;
  icon?: string;
  defaultCurrency?: string;
  simplifyDebts?: boolean;
  members?: Array<{
    userId?: string;
    displayName: string;
    email?: string;
    avatarColor?: string;
  }>;
}

export interface UpdateSplitGroupRequest {
  name?: string;
  type?: SplitGroupType;
  icon?: string;
  defaultCurrency?: string;
  simplifyDebts?: boolean;
}

export interface AddGroupMemberRequest {
  userId?: string;
  displayName: string;
  email?: string;
  avatarColor?: string;
  role?: "admin" | "member";
}

export interface SplitParticipantInput {
  userId: string;
  /** Used for `exact` (integer cents). */
  exactCents?: number;
  /** Used for `percentage` (0-100, up to 2 decimal places). */
  percentage?: number;
  /** Used for `shares` (positive integer or decimal weight). */
  shares?: number;
  /** Used for `itemized` (line items in cents). */
  items?: Array<{ label: string; amountCents: number }>;
}

export interface CreateSplitExpenseRequest {
  /**
   * SV-1: the expense's id, made by the app: `exp_` and 20 to 32 lowercase hex
   * digits. Sending the same id again, however much later, returns the stored
   * expense (200) instead of adding a second one. Left out, the server makes one.
   */
  id?: string;
  groupId?: string | null;
  description: string;
  category?: SplitExpenseCategory;
  currency?: string;
  amountCents: number;
  splitMethod: SplitMethod;
  paidByUserId?: string;
  payers?: SplitExpensePayer[];
  participants: SplitParticipantInput[];
  expenseDate?: string;
  notes?: string | null;
  receiptUrl?: string | null;
  /** Tag with an event in the same group; null clears it. */
  eventId?: string | null;
  /** Save as an unfinished Open split (`'open'`) or finalized (`'finalized'`, default). */
  status?: SplitExpenseStatus;
  /** Preserved split-options state when `status === 'open'`. A partner app may not send `'open'` (400). */
  draftState?: SplitDraftState | null;
  /**
   * HB-5: the partner's own id for this expense, at most 200 characters; kept
   * only when the caller is a partner app. Any `source` in the body is ignored.
   */
  sourceRef?: string | null;
}

export interface UpdateSplitExpenseRequest {
  description?: string;
  category?: SplitExpenseCategory;
  currency?: string;
  amountCents?: number;
  splitMethod?: SplitMethod;
  paidByUserId?: string;
  payers?: SplitExpensePayer[];
  participants?: SplitParticipantInput[];
  expenseDate?: string;
  notes?: string | null;
  receiptUrl?: string | null;
  /** Tag with an event in the same group; null clears it. */
  eventId?: string | null;
  /** Move the expense to another group the caller is in; its event tag is cleared. */
  groupId?: string;
  /** Transition between `'open'` (unfinished) and `'finalized'`. */
  status?: SplitExpenseStatus;
  /** Preserved split-options state when `status === 'open'`; cleared on `'finalized'`. A partner app may not send `'open'` (400). */
  draftState?: SplitDraftState | null;
  /** HB-5: a partner app may change its own sourceRef (at most 200 characters); ignored from anyone else. */
  sourceRef?: string | null;
}

export interface CreateSplitSettlementRequest {
  groupId?: string | null;
  fromUserId: string;
  toUserId: string;
  currency: string;
  amountCents: number;
  paymentMethod?: SettlementPaymentMethod;
  note?: string | null;
  settledAt?: string;
}

export interface CreateSplitCommentRequest {
  body: string;
  authorName?: string;
}

export interface CreateRecurringRuleRequest {
  groupId?: string | null;
  description: string;
  cadence: RecurringCadence;
  nextRunDate: string;
  expenseTemplate: CreateSplitExpenseRequest;
  /**
   * AU-2: the expense this rule was made from (the caller's own). It counts as
   * the rule's first run, so the daily job does not add it a second time.
   */
  firstExpenseId?: string;
}

export interface SplitGroupResponse {
  group: SplitGroup;
}

export interface ListSplitGroupsResponse {
  groups: SplitGroup[];
}

export interface SplitExpenseResponse {
  expense: SplitExpense;
}

export interface ListSplitExpensesResponse {
  expenses: SplitExpense[];
}

/** The ranges the Insights page offers; the windows are `rangeWindow`'s in the web app's `lib/insights.ts`. */
export type SplitInsightsRange = "1M" | "3M" | "6M" | "1Y" | "All";

/**
 * Filters for `GET /splits/expenses` across your own org and shared groups
 * (CH-6). They are ignored when `groupId`, `friendId` or `eventId` is given.
 */
export interface SplitExpenseFilters {
  /** First and last expense day, `YYYY-MM-DD`, both included. */
  from?: string;
  to?: string;
  category?: SplitExpenseCategory;
  currency?: string;
  /** A title, matched ignoring case and spacing. An empty string means untitled. */
  title?: string;
  /** Only expenses you have a share in. */
  mine?: boolean;
  /** `false` leaves out your Personal expenses. */
  personal?: boolean;
  /**
   * CH-7: one group, among the expenses these filters cover. Not `groupId`,
   * which lists a group on its own and ignores every filter here. Your
   * Personal group also takes in expenses in no group with nobody else on them.
   */
  group?: string;
  /** IV-1: only expenses this person is in, because they owe a part or paid one. Not `friendId`, which ignores every filter here. */
  person?: string;
  /**
   * `share` puts your biggest share first (needs `mine`), `amount` the biggest
   * bill; the default is newest first.
   */
  sort?: "date" | "share" | "amount";
}

/**
 * What Insights adds up (CH-7): `share` is what you owe of each expense,
 * `total` the whole amount of every expense you can see, yours or not.
 */
export type SplitInsightsBasis = "share" | "total";

export interface SplitInsightsQuery {
  range: SplitInsightsRange;
  currency: string;
  /** The caller's clock, in minutes ahead of UTC (India is 330, New York in winter is -300). */
  tz: number;
  /** `false` leaves out Personal. */
  personal: boolean;
  /** CH-7: one group; left out for all of them. Your Personal group is allowed. */
  groupId?: string;
  /** CH-7: one category; left out for all of them. */
  category?: SplitExpenseCategory;
  /** CH-7: `share` when left out. */
  basis?: SplitInsightsBasis;
  /** IV-1: only expenses this person is in: they owe a part or paid one. */
  personId?: string;
  /** IV-1: also add up by group, by person, or both. Left out of the answer unless asked for. */
  totals?: Array<"groups" | "people">;
}

/** A sum, in cents, of your shares or of whole bills (the `basis`), and how many expenses made it. */
export interface SplitInsightsTotal {
  cents: number;
  count: number;
}

/**
 * Your share, or with `basis: "total"` the whole bill, over every expense you
 * can see, in one currency. Each figure follows the rule of the same name in the web app's
 * `lib/insights.ts`.
 */
export interface SplitInsights {
  range: SplitInsightsRange;
  currency: string;
  tz: number;
  personal: boolean;
  /** The filters these figures were made with, so an answer that ignored them can be told apart. */
  groupId: string | null;
  category: SplitExpenseCategory | null;
  basis: SplitInsightsBasis;
  /** The caller's today, `YYYY-MM-DD`. */
  today: string;
  /** The days the range covers, both included; null means no bound. */
  window: { start: string | null; end: string | null };
  /** Every currency there is something to add up in, whatever the group and category; most used first. */
  currencies: string[];
  /** Whether you have any Personal expense, in any currency. */
  hasPersonal: boolean;
  /** Expenses that count in this currency, whatever the range, group and category. */
  allCount: number;
  /** The range's total and how many expenses are in it. */
  totalCents: number;
  count: number;
  /** The earliest expense day in the range; null when it is empty. */
  firstDay: string | null;
  /** The range by category, biggest first. The one figure the category filter does not narrow: it is what you choose from. */
  categories: Array<SplitInsightsTotal & { category: SplitExpenseCategory }>;
  /** Oldest first; days with nothing are left out. */
  days: Array<SplitInsightsTotal & { day: string }>;
  /** The titles you spend most on, biggest first. `key` is what `title` filters the expense list by. */
  titles: Array<SplitInsightsTotal & { title: string; key: string; lastDay: string }>;
  /**
   * The same stretch of days before the range (`previousWindow` in
   * `lib/insights.ts`), under the same filters. Null for All, and when nothing
   * was spent in it or earlier: there is nothing to compare with.
   */
  previous: { start: string; end: string; totalCents: number } | null;
  /** IV-1: the person these figures are narrowed to. Only there when one was asked for. */
  personId?: string;
  /**
   * IV-1: the range by group, biggest first, when asked for. `groupId` is null
   * for splits with other people in no group; spending of your own in no group
   * counts under your Personal group. Like the categories, it is not narrowed
   * by its own filter, `groupId`: it is what you choose from.
   */
  groups?: Array<SplitInsightsTotal & { groupId: string | null }>;
  /**
   * IV-1: the range by the other people in your expenses, biggest first, when
   * asked for. One expense counts once for each person in it, so these add up
   * to more than the total. The cents are the same as everywhere else in the
   * answer (your share, or the whole bill), not what that person owes. Not
   * narrowed by its own filter, `personId`.
   */
  people?: Array<SplitInsightsTotal & { userId: string }>;
}

export interface SplitInsightsResponse {
  insights: SplitInsights;
}

export interface SplitSettlementResponse {
  settlement: SplitSettlement;
}

export interface ListSplitSettlementsResponse {
  settlements: SplitSettlement[];
}

export interface SplitCommentResponse {
  comment: SplitComment;
}

export interface ListSplitCommentsResponse {
  comments: SplitComment[];
}

export interface ListSplitActivityResponse {
  items: SplitActivityItem[];
}

export interface SplitRecurringRuleResponse {
  rule: SplitRecurringRule;
}

export interface ListSplitRecurringRulesResponse {
  rules: SplitRecurringRule[];
}

/** A person you split with directly, without a shared group (Splitwise "Add friend"). */
export interface SplitFriend {
  id: string;
  orgId: string;
  userId: string;
  displayName: string;
  email: string | null;
  avatarColor: string;
  createdAt: string;
}

export interface CreateSplitFriendRequest {
  displayName: string;
  email?: string | null;
}

export interface SplitFriendResponse {
  friend: SplitFriend;
}

export interface ListSplitFriendsResponse {
  friends: SplitFriend[];
}

/** A comment on a recorded payment (settle-up). */
export interface SplitSettlementComment {
  id: string;
  settlementId: string;
  authorUserId: string;
  authorName: string;
  body: string;
  createdAt: string;
}

export interface SplitSettlementCommentResponse {
  comment: SplitSettlementComment;
}

export interface ListSplitSettlementCommentsResponse {
  comments: SplitSettlementComment[];
}

/** One field change in an expense edit. Money fields are integer cents. */
export interface SplitExpenseChange {
  field: "description" | "amount" | "currency" | "category" | "date" | "notes" | "payer" | "split" | "receipt" | "status";
  from: string | number | null;
  to: string | number | null;
}

export interface SplitExpenseHistoryEntry {
  id: string;
  expenseId: string;
  actorUserId: string;
  actorName: string;
  changes: SplitExpenseChange[];
  createdAt: string;
}

export interface ListSplitExpenseHistoryResponse {
  history: SplitExpenseHistoryEntry[];
}

// ── Splitwise CSV import ─────────────────────────────────────────────────────

/** How one person (a column in the Splitwise file) maps into OpenSplit. */
export type SplitwiseImportMapping =
  | { kind: "me" }
  | { kind: "user"; userId: string }
  | { kind: "new"; email?: string | null };

export interface SplitwiseImportRequest {
  /** The raw CSV text from Splitwise's "Export as spreadsheet". */
  csv: string;
  /** Preview only: parse and summarise, write nothing. */
  dryRun?: boolean;
  groupName?: string;
  groupType?: SplitGroupType;
  /** Splitwise column name → mapping. Required unless dryRun. */
  mapping?: Record<string, SplitwiseImportMapping>;
}

export interface SplitwiseImportPreview {
  members: string[];
  expenseCount: number;
  paymentCount: number;
  currencies: string[];
  firstDate: string | null;
  lastDate: string | null;
  /** Per-person final balance computed from the rows, by currency (cents). */
  balances: Record<string, Record<string, number>>;
  /** Whether those balances equal Splitwise's own "Total balance" row (null when the file has none). */
  totalsMatch: boolean | null;
  warnings: string[];
}

export interface SplitwiseImportResult {
  group: SplitGroup;
  expensesImported: number;
  paymentsImported: number;
  /** Whether the imported group's balances equal the file's. */
  balancesMatch: boolean;
  warnings: string[];
}

// ── Claiming a placeholder person ───────────────────────────────────────────

// ── People with no account yet: link a friend or bind a number (PS-9) ──────

/** Someone in a group with no account, and the number waiting for them, if any (masked). */
export interface SplitUnjoinedPerson {
  userId: string;
  displayName: string;
  avatarColor: string;
  phone: string | null;
}

export interface ListSplitUnjoinedPeopleResponse {
  people: SplitUnjoinedPerson[];
}

/** POST /groups/{id}/people/{person}/friend */
export interface LinkSplitPersonFriendRequest {
  friendUserId: string;
}

/** PUT /groups/{id}/people/{person}/phone */
export interface BindSplitPersonPhoneRequest {
  phone: string;
}

/** `joined`: someone already had the number verified and is now this person; `waiting`: they join when someone verifies it. */
export interface BindSplitPersonPhoneResponse {
  status: "joined" | "waiting";
  phone: string | null;
  userId: string | null;
}

/** A person in a group with no account behind them (added by name, imported, or a friend). */
export interface SplitClaimablePerson {
  userId: string;
  displayName: string;
  /** True when their email matches yours, so joining will claim them automatically. */
  emailMatches: boolean;
}

export interface SplitInvitePreview {
  group: { id: string; name: string; type: SplitGroupType; memberCount: number };
  alreadyMember: boolean;
  /** Placeholders carrying your email: joining makes you them automatically. */
  claimable: SplitClaimablePerson[];
  /** A personal invite: joining makes you this person. */
  person?: { userId: string; displayName: string; invitedBy: string | null } | null;
  /** A personal invite someone already used. */
  used?: boolean;
}

/** A personal invite link for one person who hasn't joined yet. */
export interface SplitPersonInvite {
  code: string;
  userId: string;
  displayName: string;
}

export interface JoinSplitInviteRequest {
  /** Ignored unless the placeholder carries your email: people are claimed through their personal invite. */
  claimUserId?: string | null;
}

// ── Payment requests for people without an account (epic payment-requests) ───

/** `ask`: they owe you. `sent`: you say you sent them money. */
export type SplitPaymentRequestKind = "ask" | "sent";

/** `said_paid` is for `ask` only: they say they've paid, and you haven't answered. */
export type SplitPaymentRequestState = "sent" | "opened" | "said_paid" | "confirmed" | "cancelled";

/** A card you shared with someone who hasn't joined. */
export interface SplitPaymentRequest {
  id: string;
  /** The secret in the link, `/pay/{code}`. */
  code: string;
  personUserId: string;
  kind: SplitPaymentRequestKind;
  currency: string;
  amountCents: number;
  state: SplitPaymentRequestState;
  /** What they say they paid. */
  saidCents: number | null;
  createdAt: string;
  /** Last shared. The same as `createdAt` until the link is used again. */
  sharedAt: string;
  openedAt: string | null;
  saidAt: string | null;
  /** When whoever should have got the money last said it hasn't come. */
  notYetAt: string | null;
  closedAt: string | null;
  expiresAt: string;
}

/**
 * How the balance between two people adds up, from the side of the one who
 * shares: `balance = lent - borrowed - settled + evened`.
 */
export interface SplitPairSum {
  currency: string;
  /** Positive when the other person owes. */
  balanceCents: number;
  /** What you paid for them. */
  lentCents: number;
  /** What they paid for you. */
  borrowedCents: number;
  /** What they have paid you back, less what you paid them. */
  settledCents: number;
  /** The part that was evened out through other people in a group. */
  evenedCents: number;
  expenseCount: number;
  /** The whole bills of those expenses. */
  expenseTotalCents: number;
  /** Names of the groups they are in. */
  groups: string[];
  /** Some of them are in no group. */
  withoutGroup: boolean;
}

export interface ListSplitPaymentRequestsResponse {
  requests: SplitPaymentRequest[];
}

export interface SplitPaymentRequestSumsResponse {
  /** One per currency that isn't settled. */
  sums: SplitPairSum[];
}

export interface CreateSplitPaymentRequestRequest {
  personUserId: string;
  currency: string;
  /** Up to what is owed. Which of you owes decides the kind. */
  amountCents: number;
}

export interface SplitPaymentRequestResponse {
  request: SplitPaymentRequest;
}

export interface ConfirmSplitPaymentRequestResponse extends SplitPaymentRequestResponse {
  /** The payment this recorded; null when it was confirmed before, or you had settled up another way. */
  settlement: SplitSettlement | null;
}

/** One expense between the two people on the link page. Names nobody else. */
export interface PublicSplitPaymentExpense {
  description: string;
  category: string;
  /** YYYY-MM-DD */
  date: string;
  groupName: string | null;
  /** The whole bill, and between how many people it was split. */
  billCents: number;
  splitBetween: number;
  /** Positive: the person who shared paid it for you. Negative: you paid it for them. */
  cents: number;
}

/** What `/pay/{code}` shows without signing in: only what is between the two people. */
export interface PublicSplitPaymentRequest {
  kind: SplitPaymentRequestKind;
  state: Exclude<SplitPaymentRequestState, "cancelled">;
  /** Who shared the link, and who it is for. */
  fromName: string;
  toName: string;
  currency: string;
  /** What is due today; what they said they paid, once they have; 0 when nothing is owed any more. */
  amountCents: number;
  /** What the card said. */
  askedCents: number;
  /** The balance changed since the card was sent, so `amountCents` isn't `askedCents`. */
  changed: boolean;
  /** Null once it is confirmed. */
  sum: SplitPairSum | null;
  expenses: PublicSplitPaymentExpense[];
  /** Where to pay; null without one, or when the currency isn't INR. */
  upiId: string | null;
  sharedAt: string;
  /** Whoever should have got the money said it hasn't come yet. */
  notYet: boolean;
}

// ── Payment handles (UPI) ────────────────────────────────────────────────────

/** Where to send money to a person. Only UPI today. */
export interface SplitPaymentHandle {
  userId: string;
  upiId: string;
  updatedAt: string;
}

export interface ListSplitPaymentHandlesResponse {
  handles: SplitPaymentHandle[];
}

export interface SetSplitPaymentHandleRequest {
  /** A UPI ID such as name@okhdfcbank; null removes it. */
  upiId: string | null;
}

// ── Notifications ───────────────────────────────────────────────────────────

export type SplitNotificationType =
  | "expense_added"
  | "expense_updated"
  | "expense_deleted"
  | "comment_added"
  | "payment_recorded"
  | "reminder"
  | "member_added"
  /** RS-5: your unsplit bills are about to be deleted. */
  | "bill_expiring"
  /** AU-4: your share of last month, sent once on the 1st. */
  | "monthly_summary";

export const SPLIT_NOTIFICATION_TYPES: readonly SplitNotificationType[] = [
  "expense_added",
  "expense_updated",
  "expense_deleted",
  "comment_added",
  "payment_recorded",
  "reminder",
  "member_added",
  "bill_expiring",
  "monthly_summary",
];

/** One entry in a person's inbox. Lists across every org they belong to. */
export interface SplitNotification {
  id: string;
  type: SplitNotificationType;
  title: string;
  body: string;
  groupId: string | null;
  groupName: string | null;
  expenseId: string | null;
  settlementId: string | null;
  actorUserId: string | null;
  actorName: string | null;
  amountCents: number | null;
  currency: string | null;
  createdAt: string;
  readAt: string | null;
}

export interface ListSplitNotificationsResponse {
  notifications: SplitNotification[];
  unreadCount: number;
  nextCursor: string | null;
}

export interface MarkSplitNotificationsReadRequest {
  ids?: string[];
  all?: boolean;
}

export interface MarkSplitNotificationsReadResponse {
  unreadCount: number;
}

export type SplitNotificationPreferences = Record<SplitNotificationType, boolean>;

export interface SplitNotificationPreferencesResponse {
  preferences: SplitNotificationPreferences;
}

export interface SetSplitNotificationPreferencesRequest {
  preferences: Partial<SplitNotificationPreferences>;
}

export interface SendSplitReminderRequest {
  toUserId: string;
  groupId?: string | null;
  amountCents: number;
  currency: string;
  note?: string;
}

export type SendSplitReminderResponse =
  | { sent: true }
  | { sent: false; reason: "placeholder" | "disabled" };

// ── Scan (AI image read: a receipt or an odometer) ─────────────────────────
// POST /v1/organizations/{org}/splits/scan. Reads one photo and returns what
// is printed on it; writes nothing. Money is in integer minor units.

export const SPLIT_SCAN_MEDIA_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export type SplitScanMediaType = (typeof SPLIT_SCAN_MEDIA_TYPES)[number];
export type SplitScanHint = "receipt" | "odometer";
/** Largest photo accepted, decoded. */
export const SPLIT_SCAN_MAX_BYTES = 5 * 1024 * 1024;
export const SPLIT_SCAN_MAX_ITEMS = 200;
/** Scans per person per rolling hour. */
export const SPLIT_SCAN_HOURLY_LIMIT = 30;
/** Scans per person per UTC day (RS-5, owner call 2026-12-01). The AI read is what costs money. */
export const SPLIT_SCAN_DAILY_LIMIT = 100;

export const SPLIT_SCAN_CATEGORIES = [
  "food",
  "groceries",
  "transport",
  "travel",
  "shopping",
  "utilities",
  "entertainment",
  "general",
] as const;
export type SplitScanCategory = (typeof SPLIT_SCAN_CATEGORIES)[number];

export interface SplitScanReceiptItem {
  name: string;
  quantity: number;
  unitCents: number | null;
  totalCents: number;
}

export interface SplitScanReceipt {
  merchant: string | null;
  /** YYYY-MM-DD */
  date: string | null;
  /** ISO 4217 guess */
  currency: string | null;
  items: SplitScanReceiptItem[];
  subtotalCents: number | null;
  taxCents: number | null;
  taxLabel: string | null;
  serviceCents: number | null;
  discountCents: number | null;
  tipCents: number | null;
  totalCents: number | null;
  category: SplitScanCategory | null;
}

export const SPLIT_ODOMETER_VEHICLE_TYPES = ["car", "motorbike", "scooter", "auto", "truck", "other"] as const;
export const SPLIT_ODOMETER_FUELS = ["petrol", "diesel", "cng", "electric", "hybrid"] as const;
export const SPLIT_ODOMETER_ECONOMY_UNITS = ["km/l", "l/100km", "mpg", "km/kWh", "kWh/100km", "mi/kWh"] as const;

export interface SplitScanOdometer {
  /** The total distance (ODO). Null when only a trip meter is visible. */
  reading: number | null;
  unit: "km" | "mi";
  /** Trip meters shown, e.g. [{ label: "A", value: 182.4 }]; the one on screen first. */
  trips?: Array<{ label: string | null; value: number }>;
  /** What the dashboard suggests about the vehicle; every part may be null. */
  vehicle?: {
    type: (typeof SPLIT_ODOMETER_VEHICLE_TYPES)[number] | null;
    make: string | null;
    model: string | null;
    fuel: (typeof SPLIT_ODOMETER_FUELS)[number] | null;
  } | null;
  /** 0-100, from the fuel or battery gauge. */
  fuelLevelPercent?: number | null;
  /** Distance to empty, in `unit`. */
  rangeRemaining?: number | null;
  /** Average economy shown, e.g. { value: 18.2, unit: "km/l" }. */
  economy?: { value: number; unit: (typeof SPLIT_ODOMETER_ECONOMY_UNITS)[number] } | null;
}

export interface SplitScanResult {
  kind: "receipt" | "odometer" | "other";
  /** 0..1 */
  confidence: number;
  receipt: SplitScanReceipt | null;
  odometer: SplitScanOdometer | null;
  /** One short sentence for the UI. */
  summary: string;
}

export interface SplitScanRequest {
  /** base64, no data: prefix */
  image: string;
  mediaType: SplitScanMediaType;
  hint?: SplitScanHint | null;
}

export interface SplitScanResponse {
  scan: SplitScanResult;
}

// ── Bills (saved scans) ─────────────────────────────────────────────────────
// A bill belongs to the person who saved it, across orgs. Pending until
// linked to an expense, then used. List/detail responses never carry the image.

/** Largest bill image accepted, decoded (RS: the phone shrinks to ~150–300 KB first). */
export const SPLIT_BILL_IMAGE_MAX_BYTES = 1.5 * 1024 * 1024;
/** Receipt storage each person gets, summed over their bills' photos (RS, owner call 2026-12-01). */
export const SPLIT_BILL_STORAGE_LIMIT_BYTES = 250 * 1024 * 1024;
/** RS-5: an unsplit bill is deleted this many days after it last became unsplit, unless its owner turned that off. */
export const SPLIT_BILL_EXPIRY_DAYS = 90;
/** RS-5: the owner is told this many days before; a bill is never deleted sooner than this after the warning. */
export const SPLIT_BILL_EXPIRY_WARNING_DAYS = 7;
export type SplitBillStatus = "pending" | "used";

export interface SplitBill {
  id: string;
  kind: SplitScanResult["kind"];
  status: SplitBillStatus;
  merchant: string | null;
  totalCents: number | null;
  currency: string | null;
  date: string | null;
  summary: string;
  expenseId: string | null;
  createdAt: string;
  usedAt: string | null;
  /**
   * RS-5: when an unsplit bill will be deleted, on GET /bills only. Null or
   * absent for a split bill, or when its owner turned expiry off.
   */
  expiresAt?: string | null;
  scan: SplitScanResult;
}

export interface SaveSplitBillRequest {
  scan: SplitScanResult;
  /** data:image/jpeg;base64,… (png/webp also accepted), ≤ 1.5 MB decoded */
  image: string;
}
export interface SplitBillResponse {
  bill: SplitBill;
}
export interface ListSplitBillsResponse {
  bills: SplitBill[];
}
export interface SplitBillImageResponse {
  image: string;
}
/** GET /bills/usage: the caller's receipt storage, today's scans and bill settings. */
export interface SplitBillUsageResponse {
  usedBytes: number;
  limitBytes: number;
  /** Bills that hold a photo. */
  count: number;
  /** RS-5: AI scans made today (UTC), of `scanDailyLimit`. */
  scansToday: number;
  scanDailyLimit: number;
  /** RS-5: whether unsplit bills are deleted after `expiryDays` (on unless turned off). */
  expirePending: boolean;
  expiryDays: number;
}
/** PUT /bills/settings (RS-5). */
export interface SetSplitBillSettingsRequest {
  expirePending: boolean;
}
export interface SplitBillSettingsResponse {
  expirePending: boolean;
}
/**
 * Budgets (epic budgets, BG-2): one person's monthly limit on their own share,
 * for one category or for everything, in one currency. The server stores the
 * limit only; what was spent is worked out by the app.
 */
export type SplitBudgetCategory = SplitExpenseCategory | "all";
/** The largest limit a budget takes, in minor units. The smallest is 1. */
export const SPLIT_BUDGET_MAX_CENTS = 100_000_000_000;
export interface SplitBudget {
  category: SplitBudgetCategory;
  currency: string;
  limitCents: number;
  updatedAt: string;
}
/** GET /budgets: the caller's own budgets. */
export interface ListSplitBudgetsResponse {
  budgets: SplitBudget[];
  /** False while the server can't store budgets yet (deployed ahead of its table). */
  ready: boolean;
}
/** PUT /budgets: sets the budget for this category and currency. */
export interface SetSplitBudgetRequest {
  category: SplitBudgetCategory;
  currency: string;
  limitCents: number;
}
export interface SplitBudgetResponse {
  budget: SplitBudget;
}
/** DELETE /budgets?category=&currency= */
export interface DeleteSplitBudgetResponse {
  deleted: boolean;
}
export interface LinkSplitBillRequest {
  expenseId: string | null;
}
export interface DeleteSplitBillResponse {
  id: string;
}
export interface SplitExpenseReceiptResponse {
  bill: SplitBill | null;
  image: string | null;
}
/** An event inside a group (a party, a trip day) that tags expenses. */
export interface SplitEvent {
  id: string;
  groupId: string;
  name: string;
  emoji: string;
  startDate: string;
  endDate: string | null;
  notes: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  /** Count of live expenses tagged with this event. */
  expenseCount: number;
}

export interface ListSplitEventsResponse {
  events: SplitEvent[];
}

export interface CreateSplitEventRequest {
  name: string;
  emoji?: string;
  startDate?: string;
  endDate?: string | null;
  notes?: string | null;
}

export type UpdateSplitEventRequest = Partial<CreateSplitEventRequest>;

// ── Phone numbers (epic mobile-apps, MB-11) ────────────────────────────────

/** Your verified number, as only you see it. */
export interface SplitPhoneNumber {
  /** E.164, e.g. +919876543210. */
  e164: string;
  /** Whether friends can find you from their contacts by this number. */
  findable: boolean;
  verifiedAt: string;
}

/** How a number can be verified: a Firebase SMS (MB-14) or a WhatsApp code (MB-11). */
export type SplitPhoneMethod = "sms" | "whatsapp";

/** What the page needs to start Firebase phone sign-in; all of it is public. */
export interface SplitFirebaseWebConfig {
  projectId: string;
  apiKey: string;
  authDomain: string;
  appId?: string;
}

export interface GetSplitPhoneResponse {
  phone: SplitPhoneNumber | null;
  /** False while the server can verify numbers neither way. */
  available: boolean;
  /** The ways this server can verify a number, preferred first: SMS, then WhatsApp. */
  methods: SplitPhoneMethod[];
  /** Present when "sms" is in `methods`. */
  firebase: SplitFirebaseWebConfig | null;
}

export interface VerifySplitPhoneSmsRequest {
  /** The Firebase ID token from a phone sign-in; its phone_number becomes yours. */
  idToken: string;
}

export interface StartSplitPhoneVerificationRequest {
  /** As typed; a 10-digit number is taken as Indian (+91). */
  phone: string;
}

export interface StartSplitPhoneVerificationResponse {
  /** The number the code went to, partly hidden: +91 98•••••210. */
  sentTo: string;
  expiresInSeconds: number;
  /** Seconds before another code can be sent. */
  resendInSeconds: number;
}

export interface VerifySplitPhoneRequest {
  code: string;
}

export interface UpdateSplitPhoneRequest {
  findable: boolean;
}

/**
 * A phone number in E.164 form, or null when it can't be one. Spaces, dashes,
 * dots and brackets are ignored; "00" counts as "+"; a bare 10-digit number
 * (or one with a leading 0) gets `defaultCountry`'s code.
 */
export function normalizePhone(input: string, defaultCountry = "91"): string | null {
  let s = input.trim().replace(/[\s\-().]/g, "");
  if (s.startsWith("00")) s = `+${s.slice(2)}`;
  if (s.startsWith("+")) {
    const digits = s.slice(1);
    return /^[1-9]\d{7,14}$/.test(digits) ? `+${digits}` : null;
  }
  if (!/^\d+$/.test(s)) return null;
  if (s.length === 11 && s.startsWith("0")) s = s.slice(1);
  if (s.length === 10) return `+${defaultCountry}${s}`;
  if (s.length === 12 && s.startsWith(defaultCountry)) return `+${s}`;
  return null;
}

/** "+91 98•••••210": enough to recognise your own number, not to read someone else's. */
export function maskPhone(e164: string): string {
  const d = e164.replace(/^\+/, "");
  const cc = d.length > 10 ? d.slice(0, d.length - 10) : "";
  const rest = d.slice(cc.length);
  return `+${cc}${cc ? " " : ""}${rest.slice(0, 2)}${"•".repeat(Math.max(rest.length - 5, 0))}${rest.slice(-3)}`;
}

// ── Contact matching (epic mobile-apps, MB-12) ─────────────────────────────

export interface MatchSplitContactsRequest {
  /** SHA-256 (hex) of each contact's E.164 number; at most 3000. */
  hashes: string[];
}

/** A contact of yours who is on SplitEco and lets friends find them. */
export interface SplitContactMatch {
  /** Which of your hashes matched, so the app can show your own name for them. */
  hash: string;
  userId: string;
  /** Their profile name; null when they haven't set one (use your contact's name). */
  displayName: string | null;
  avatarUrl: string | null;
  avatarColor: string;
}

export interface MatchSplitContactsResponse {
  matches: SplitContactMatch[];
}
