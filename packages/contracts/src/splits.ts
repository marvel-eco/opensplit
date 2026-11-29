export type SplitGroupType = "home" | "trip" | "couple" | "other";

export type SplitExpenseCategory =
  | "food"
  | "transport"
  | "lodging"
  | "utilities"
  | "entertainment"
  | "groceries"
  | "general";

export type SplitMethod = "equal" | "exact" | "percentage" | "shares" | "itemized";

export type SettlementPaymentMethod = "cash" | "upi" | "venmo" | "bank" | "other";

export type RecurringCadence = "weekly" | "biweekly" | "monthly" | "yearly";

export interface SplitGroupMember {
  id: string;
  groupId: string;
  userId: string;
  displayName: string;
  email: string | null;
  avatarColor: string;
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
  createdBy: string;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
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
  /** Positive means friend owes current actor; negative means actor owes friend. */
  netBalances: CurrencyAmount[];
  sharedGroupIds: string[];
}

export interface OrgBalancesResponse {
  actorUserId: string;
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
  actorUserId: string;
  actorName: string;
  createdAt: string;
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
  field: "description" | "amount" | "currency" | "category" | "date" | "notes" | "payer" | "split" | "receipt";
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
  claimable: SplitClaimablePerson[];
}

export interface JoinSplitInviteRequest {
  /** "I'm this person": take over a placeholder's history instead of joining as someone new. */
  claimUserId?: string | null;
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
  | "member_added";

export const SPLIT_NOTIFICATION_TYPES: readonly SplitNotificationType[] = [
  "expense_added",
  "expense_updated",
  "expense_deleted",
  "comment_added",
  "payment_recorded",
  "reminder",
  "member_added",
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
