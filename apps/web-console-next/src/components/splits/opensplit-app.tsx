"use client";

import * as React from "react";

import { useQueries, useQueryClient } from "@tanstack/react-query";
import {
  Banknote,
  MessageCircle,
  AlertTriangle,
  X,
  BookUser,
  Activity as ActivityIcon,
  Calendar,
  Check,
  ChevronRight,
  QrCode,
  Shield,
  SunMoon,
  HelpCircle,
    SlidersHorizontal,
  Search,
  ReceiptText,
  Users,
  ChevronDown,
  Copy,
  Download,
  Bell,
  X as XIcon,
  Flag,
  LayoutGrid,
  List,
  Plus,
  Repeat,
  Settings,
  Tag,
  User as UserIcon,
  UserPlus,
  Sparkles,
  Wallet,
  Receipt,
  Upload,
  KeyRound,
  Coins,
  Info,
  Home as HomeIcon,
  Handshake,
  PartyPopper,
  HandCoins,
  Scale,
  BarChart3,
  Gauge,
  LogOut,
  Phone,
  Mail,
} from "lucide-react";
import type {
  GroupBalancesResponse,
  CreateSplitExpenseRequest,
  CreateSplitGroupRequest,
  CreateSplitSettlementRequest,
  RecurringCadence,
  SplitEvent,
  SplitActivityItem,
  SplitExpense,
  SplitGroup,
  SplitRecurringRule,
  SplitSettlement,
  UpdateSplitGroupRequest,
} from "@saas/contracts/splits";
import { useSession } from "@/lib/session";
import { useOrgBySlug } from "@/lib/use-org";
import { useApiQuery, qk } from "@/lib/query";
import { wrap } from "@/lib/api";
import { cn } from "@/lib/cn";
import {
  CATEGORY_META,
  CURRENCIES,
  GROUP_TYPE_META,
  formatBalancesList,
  formatCents,
  formatShortDate,
  groupExpensesByMonth,
  resolveDefaultCurrency,
} from "@/lib/splits-format";
import { AddExpenseSheet, type ParticipantOption } from "./add-expense-sheet";
import { SettleUpSheet, type SettleUpPrefill } from "./settle-up-sheet";
import { CreateGroupSheet } from "./create-group-sheet";
import { GroupTypeArt } from "./group-type-art";
import { ExpenseDetailInline, ExpenseDetailPage } from "./expense-detail-drawer";
import { GroupSettingsSheet } from "./group-settings-sheet";
import { UnjoinedPersonRow } from "./unjoined-person-row";
import { FriendSettingsSheet } from "./friend-settings-sheet";
import { phaseWords, rowOnScreen, SaveFlight, SaveTile, SavingRow, type Flight, type RowSave } from "./save-into-row";
import { ImportSplitwiseSheet, apiMessage } from "./import-splitwise-sheet";
import { RecurringSettingsSheet, type RecurringChange } from "./recurring-settings-sheet";
import QRCode from "qrcode";
import { RemindEveryoneSheet, type RemindResult } from "./remind-everyone-sheet";
import { ShareRequestSheet, type ShareRequestTarget } from "./share-request-sheet";
import { RequestPanel } from "./request-panel";
import { UPI_ID_RE, upiLink } from "@/lib/upi";
import {
  canPickContact,
  canReadContacts,
  haptic,
  hasNativeTabBar,
  compactAfterScroll,
  hideNativeTabBar,
  isCovered,
  onNativePushToken,
  onNativeTab,
  onPushOpened,
  onSharedImage,
  pickContact,
  setNativeTabBar,
  showNativeTabBar,
  updateWidget,
  widgetLines,
  type NativeTab,
} from "@/lib/native";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import { BrandMark } from "./brand-mark";
import { HomeInsights, storedFlag } from "./home-insights";
import { InsightsPage } from "./insights-page";
import { QUICK_LOOK_CSS, QuickLook, useSlideAside } from "./quick-look";
import { BudgetsPage } from "./budgets-section";
import { useBackLayers } from "@/lib/use-back-layers";
import { SearchBar } from "./search-bar";
import { EventPage, EventsListPage } from "./event-pages";
import { Splash } from "./splash";
import { PaymentPage } from "./payment-page";
import { BillsList } from "./bills";
import type { ScanResult } from "./scan-sheet";
import { MyAvatar, ProfilePhotoPicker } from "./profile-photo";
import { NotificationBell, NotificationSettings, NotificationsPage, type AppNotification, type NotificationPrefs, type NotificationType } from "./notifications";
import { StatusBarFill } from "./status-bar-fill";
import { useInstallApp } from "@/lib/install-app";
import { CategoryTile, OpenTargetsContext, PILL_BTN, PatternAvatar, PersonNamesContext, PersonPhotosContext, BackIcon, ROUND_BTN, SwitchKnob, TapName, type OpenTargets } from "./kit";
import { mcpServerUrl, mcpWorkerOrigin } from "@/lib/app-config";
import { disconnectFlow, mcpConnectApi } from "@/lib/mcp-connect";
import { isPartnerDelegation, scopeSummary } from "@/lib/oidc-consent";
import type { Delegation, DelegationScope } from "@saas/contracts/delegations";
import { InviteSheet } from "./invite-sheet";
import { PushCard } from "./push-card";
import { PhoneSettings } from "./phone-settings";
import { AuthCard } from "./auth-step";
import { EmailSettings } from "./email-settings";
import { GoogleSettings } from "./google-settings";
import { findContactsOnSplitEco } from "@/lib/contacts";
import { LaunchScreen } from "./launch-screen";
import { activityDay, activityRow, needsExpense, type ActivityRow } from "@/lib/activity-rows";
import { APP_BACKGROUND, APP_THEME_LABELS, appBackground, readAppTheme, saveAppTheme, type AppTheme } from "@/lib/app-theme";
import { OfflineBanner } from "./offline-banner";
import { NotJoinedPill } from "./not-joined-pill";
import { leavePage } from "@/lib/back-stack";
import { settleWithin } from "@/lib/sign-out";
import { forgetPushOnSignOut, resyncPush } from "@/lib/push";
import { AdminAnalyticsSheet } from "./admin-analytics-sheet";
import { JoinGroupSheet } from "./join-group-sheet";
import { joinUrl, parseInvite, takePendingJoin } from "@/lib/pending-join";
import { once } from "@/lib/once";
import { owersInGroup, type Ower } from "@/lib/remind-everyone";
import { useRealtime } from "@/lib/realtime";
import { SwModal, SW_GLOBAL_CSS, SW_BTN, SW_BTN_GREY, SW_BTN_MAIN } from "./sw-ui";
import { ConfirmHost, useOpenConfirm } from "./confirm-dialog";
import { answerConfirm, confirmDialog } from "@/lib/confirm";
import { type FeedFilter, NO_FEED_FILTER, expenseMatchesFilter, feedFilterCount, feedFilterOptions, paymentMatchesFilter } from "@/lib/feed-filter";
import { balanceBreakdown, pairEffect } from "@/lib/balance-breakdown";
import { addToBalances, addToGroupBalances } from "@/lib/instant-balances";
import { isSolo, newExpenseId, outboxRow, withWaiting, type OutboxItem } from "@/lib/outbox";
import { othersIn, startPlace, type LastSplit } from "@/lib/ready-answers";
import { landing } from "@/lib/save-landing";
import { useHeld, useOutbox } from "@/lib/use-outbox";
import { betweenYou, bothIn, pairLines, pairLineWhere, type PairLine } from "@/lib/person-page";
import { FeedFilterSheet, monthLabel } from "./feed-filter-sheet";
import { WhyAmountSheet, type WhyAmount } from "./why-amount-sheet";
import { SwipeRow } from "./swipe-row";

type TabId = "groups" | "friends" | "account" | "dashboard" | "activity" | "all" | "recurring" | "group" | "friend";

export function SplitEcoApp({ orgSlug }: { orgSlug: string }) {
  const { client, target, token, setToken } = useSession();
  const queryClient = useQueryClient();
  const { org, loading: orgLoading } = useOrgBySlug(orgSlug);
  const orgId = org?.id ?? "";

  const [activeTab, setActiveTab] = React.useState<TabId>("dashboard");
  const [recurringRule, setRecurringRule] = React.useState<SplitRecurringRule | null>(null);
  const [selectedGroupId, setSelectedGroupId] = React.useState<string | null>(null);
  const [selectedFriendId, setSelectedFriendId] = React.useState<string | null>(null);
  const [addExpenseOpen, setAddExpenseOpen] = React.useState(false);
  const [createGroupOpen, setCreateGroupOpen] = React.useState(false);
  const [settlePrefill, setSettlePrefill] = React.useState<SettleUpPrefill | null>(null);
  const [detailExpense, setDetailExpense] = React.useState<SplitExpense | null>(null);
  const [addMemberName, setAddMemberName] = React.useState("");
  const [showAddMember, setShowAddMember] = React.useState(false);
  // MB-4: the phone's contacts picker fills the add-person name, where there is one.
  const [canContacts, setCanContacts] = React.useState(false);
  React.useEffect(() => setCanContacts(canPickContact()), []);
  const [inviteCodeInput, setInviteCodeInput] = React.useState("");
  const [showJoinInvite, setShowJoinInvite] = React.useState(false);
  const [inviteGroupId, setInviteGroupId] = React.useState<string | null>(null);
  const [joinOpen, setJoinOpen] = React.useState(false);
  const [analyticsOpen, setAnalyticsOpen] = React.useState(false);
  const [joinCode, setJoinCode] = React.useState<string | null>(null);
  const openJoin = (code: string | null = null) => {
    setJoinCode(code);
    setJoinOpen(true);
  };
  // Push already on in this browser: keep the API's record pointing at whoever is signed in.
  React.useEffect(() => {
    if (orgId) void resyncPush(client, orgId).catch(() => undefined);
  }, [client, orgId]);
  // MB-5, phone app: FCM rotated the token → register the new one; a tapped
  // notification → open its group and expense (a reload runs the deep link below).
  React.useEffect(() => {
    if (!orgId) return;
    return onNativePushToken(() => void resyncPush(client, orgId).catch(() => undefined));
  }, [client, orgId]);
  React.useEffect(
    () =>
      onPushOpened((path) => {
        if (path !== window.location.pathname + window.location.search) window.location.assign(path);
      }),
    [],
  );
  // An invite link (`/join?code=…`) opened before or during sign-in.
  React.useEffect(() => {
    const code = takePendingJoin();
    if (code) openJoin(code);
  }, []);
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [settleChoices, setSettleChoices] = React.useState<SettleUpPrefill[] | null>(null);
  const [openPaymentId, setOpenPaymentId] = React.useState<string | null>(null);
  const [showSettled, setShowSettled] = React.useState(false);
  const [oweOpen, setOweOpen] = React.useState(true);
  const [theme, setTheme] = React.useState<AppTheme>(readAppTheme);
  const installApp = useInstallApp();
  const [barColor, setBarColor] = React.useState("#ffffff");
  const [installHidden, setInstallHidden] = React.useState(true);
  React.useEffect(() => {
    try {
      setInstallHidden(window.localStorage.getItem("opensplit.installDismissed") === "1");
    } catch {
      setInstallHidden(false);
    }
  }, []);
  const startInstall = async () => {
    const r = await installApp.install();
    if (r === "instructions") setAccountPage("install");
  };
  React.useEffect(() => {
    const apply = () => {
      const bg = appBackground(theme, window.matchMedia("(prefers-color-scheme: dark)").matches);
      setBarColor(bg);
      document.documentElement.style.backgroundColor = bg;
      document.body.style.backgroundColor = bg;
      let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"][data-sw]');
      if (!meta) {
        meta = document.createElement("meta");
        meta.name = "theme-color";
        meta.dataset.sw = "1";
        document.head.appendChild(meta);
      }
      meta.content = bg;
      document.querySelectorAll('meta[name="theme-color"]:not([data-sw])').forEach((m) => m.setAttribute("media", "not all"));
    };
    apply();
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [theme]);
  const [myQr, setMyQr] = React.useState<string | null>(null);
  const [accountPage, setAccountPage] = React.useState<
    "profile" | "code" | "payments" | "phone" | "email" | "join" | "appearance" | "currency" | "about" | "ai" | "apps" | "install" | "notifications" | "bills" | "budgets" | null
  >(null);
  const [nameDraft, setNameDraft] = React.useState("");
  const [savingName, setSavingName] = React.useState(false);
  const [defaultCurrency, setDefaultCurrency] = React.useState<string | null>(null);
  React.useEffect(() => {
    try {
      setDefaultCurrency(window.localStorage.getItem("opensplit.defaultCurrency"));
    } catch {
      // storage blocked
    }
  }, []);
  // "Add settle up date": a per-group target date, kept on this device.
  const [settleBy, setSettleBy] = React.useState<Record<string, string>>({});
  React.useEffect(() => {
    try {
      setSettleBy(JSON.parse(window.localStorage.getItem("opensplit.settleBy") ?? "{}") as Record<string, string>);
    } catch {
      // storage blocked
    }
  }, []);
  const saveSettleBy = (groupId: string, date: string | null) => {
    setSettleBy((prev) => {
      const next = { ...prev };
      if (date) next[groupId] = date;
      else delete next[groupId];
      try {
        window.localStorage.setItem("opensplit.settleBy", JSON.stringify(next));
      } catch {
        // storage blocked
      }
      return next;
    });
  };
  // Each screen opens at the top (the scroller is shared between screens).
  const scrollerRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    scrollerRef.current?.scrollTo({ top: 0 });
  }, [activeTab, selectedGroupId, selectedFriendId]);
  const [listFilter, setListFilter] = React.useState<"all" | "outstanding" | "owe" | "owed">("all");
  const [importOpen, setImportOpen] = React.useState(false);
  const [isPhone, setIsPhone] = React.useState(false);
  React.useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    const sync = () => setIsPhone(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  const [editingExpense, setEditingExpense] = React.useState<SplitExpense | null>(null);
  /** Show the full-page expense detail on desktop too (opened from Bills, not a list row). */
  const [detailOverlay, setDetailOverlay] = React.useState(false);
  React.useEffect(() => {
    if (!detailExpense) setDetailOverlay(false);
  }, [detailExpense]);
  const [copyingExpense, setCopyingExpense] = React.useState<SplitExpense | null>(null);
  const [settingsGroup, setSettingsGroup] = React.useState<SplitGroup | null>(null);
  const [settingsFriendId, setSettingsFriendId] = React.useState<string | null>(null);
  const [searchOpen, setSearchOpen] = React.useState(false);
  const [online, setOnline] = React.useState(true);
  const [lastSync, setLastSync] = React.useState<Date | null>(null);
  React.useEffect(() => {
    const sync = () => setOnline(navigator.onLine);
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);
  const [searchQ, setSearchQ] = React.useState("");
  const [groupPanel, setGroupPanel] = React.useState<"people" | "balances" | "insights" | null>(null);
  // Narrowing a group or friend feed by person, category and month; reset on leaving the page.
  const [feedFilter, setFeedFilter] = React.useState<FeedFilter>(NO_FEED_FILTER);
  const [filterOpen, setFilterOpen] = React.useState(false);
  const [why, setWhy] = React.useState<WhyAmount | null>(null);
  // Events: the group's events list, one open event, and the event a new expense starts in.
  const [eventsOpen, setEventsOpen] = React.useState(false);
  // CH-2: the Insights page, opened from Home.
  const [insightsOpen, setInsightsOpen] = React.useState(false);
  /** IV-2: where the full view opens; null is its own start. */
  const [insightsStart, setInsightsStart] = React.useState<React.ComponentProps<typeof InsightsPage>["start"]>(null);
  const [openEventId, setOpenEventId] = React.useState<string | null>(null);
  const [addEventId, setAddEventId] = React.useState<string | null>(null);
  const [openSplitsOnly, setOpenSplitsOnly] = React.useState(false);
  React.useEffect(() => {
    // Phones open on Home (the "friends" tab), like Splitwise. Deep links
    // (?group / ?friend / ?settle, notification taps) run after data loads and still win.
    if (window.matchMedia("(max-width: 767px)").matches) setActiveTab("friends");
  }, []);
  const [toast, setToast] = React.useState<{
    text: string;
    tone?: "ok" | "error";
    undoExpenseId?: string;
    undoPaymentId?: string;
  } | null>(null);
  /** Every "Are you sure?" goes through the one native-style alert (OL-21). */
  const askConfirm = React.useCallback(
    (title: string, body: string, action: string, typed?: string) => confirmDialog({ title, body, action, ...(typed ? { typed } : {}) }),
    [],
  );
  const confirming = useOpenConfirm();

  const showToast = React.useCallback((text: string, undoExpenseId?: string) => {
    setToast({ text, ...(undoExpenseId ? { undoExpenseId } : {}) });
    setTimeout(() => {
      setToast((curr) => (curr?.text === text ? null : curr));
    }, 5000);
  }, []);
  const showError = React.useCallback((text: string) => {
    setToast({ text, tone: "error" });
    setTimeout(() => {
      setToast((curr) => (curr?.text === text ? null : curr));
    }, 8000);
  }, []);
  const showUndoPayment = React.useCallback((text: string, undoPaymentId: string) => {
    setToast({ text, undoPaymentId });
    setTimeout(() => {
      setToast((curr) => (curr?.text === text ? null : curr));
    }, 6000);
  }, []);

  const profileQuery = useApiQuery(
    qk.profile(),
    () => wrap(async () => (await client.auth.getProfile()).user),
    { enabled: !!orgId },
  );

  // In-app notifications: polled every minute and whenever the app comes back to the front.
  const [notifOpen, setNotifOpen] = React.useState(false);
  // Scanned bills (Account → Bills) and the one being split now.
  const [billToSplit, setBillToSplit] = React.useState<{ id: string; scan: ScanResult; imageDataUrl: string | null } | null>(null);
  const [scanOnOpen, setScanOnOpen] = React.useState(false);
  const [sharedFile, setSharedFile] = React.useState<File | null>(null);
  // AU-4: a tapped monthly-summary push arrives as `?insights=1`.
  React.useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("insights") !== "1") return;
    url.searchParams.delete("insights");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    setInsightsOpen(true);
  }, []);
  // A photo shared into SplitEco from another app (see sw.js share target).
  React.useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("share") !== "1") return;
    url.searchParams.delete("share");
    window.history.replaceState(null, "", url.pathname + (url.search ? url.search : ""));
    void (async () => {
      try {
        const cache = await caches.open("spliteco-share");
        const res = await cache.match("/shared-file");
        if (!res) return;
        const blob = await res.blob();
        const name = decodeURIComponent(res.headers.get("x-name") ?? "shared");
        await cache.delete("/shared-file");
        setSharedFile(new File([blob], name, { type: blob.type || "image/jpeg" }));
        setAddExpenseOpen(true);
      } catch {
        // nothing shared, or storage unavailable
      }
    })();
  }, []);
  // The phone app: a photo shared from Photos or WhatsApp (MB-6) opens the same scanner.
  React.useEffect(
    () =>
      onSharedImage((file) => {
        setSharedFile(file);
        setAddExpenseOpen(true);
      }),
    [],
  );
  const billsQuery = useApiQuery(
    ["splitBills", orgId] as const,
    () => wrap(async () => (await client.splits.listBills(orgId, { status: "all" })).bills),
    { enabled: !!orgId },
  );
  const billUsageQuery = useApiQuery(
    ["splitBills", orgId, "usage"] as const,
    () => wrap(async () => await client.splits.getBillUsage(orgId)),
    { enabled: !!orgId && accountPage === "bills" },
  );
  const receiptQuery = useApiQuery(
    ["splitExpenseReceipt", orgId, detailExpense?.id ?? "none"] as const,
    () => wrap(async () => (await client.splits.getExpenseReceipt(orgId, detailExpense!.id)).image),
    { enabled: !!orgId && !!detailExpense },
  );
  const editReceiptQuery = useApiQuery(
    ["splitExpenseReceipt", orgId, editingExpense?.id ?? "none"] as const,
    () => wrap(async () => (await client.splits.getExpenseReceipt(orgId, editingExpense!.id)).image),
    { enabled: !!orgId && !!editingExpense },
  );
  const loadBillImage = React.useCallback(
    (billId: string) =>
      queryClient.fetchQuery({
        queryKey: ["splitBillImage", billId],
        queryFn: async () => (await client.splits.getBillImage(orgId, billId)).image,
        staleTime: Infinity,
      }),
    [client, orgId, queryClient],
  );
  const pendingBills = (billsQuery.data ?? []).filter((b) => b.status === "pending").length;
  const notificationsQuery = useApiQuery(
    ["splitNotifications", orgId] as const,
    () => wrap(async () => await client.splits.listNotifications(orgId, { limit: 50 })),
    { enabled: !!orgId },
  );
  React.useEffect(() => {
    if (!orgId) return;
    const refresh = () => void queryClient.invalidateQueries({ queryKey: ["splitNotifications", orgId] });
    const t = window.setInterval(refresh, 60_000);
    const onVis = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.clearInterval(t);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [orgId, queryClient]);
  const unreadCount = notificationsQuery.data?.unreadCount ?? 0;
  const notifPrefsQuery = useApiQuery(
    ["splitNotificationPrefs", orgId] as const,
    () => wrap(async () => (await client.splits.getNotificationPreferences(orgId)).preferences),
    { enabled: !!orgId && accountPage === "notifications" },
  );
  type Inbox = { notifications: AppNotification[]; unreadCount: number; nextCursor: string | null };
  /** Change the inbox on screen now; the server catches up (and wins on refetch). */
  const editInbox = (fn: (list: AppNotification[]) => AppNotification[]) =>
    queryClient.setQueryData<Inbox>(["splitNotifications", orgId], (prev) => {
      if (!prev) return prev;
      const notifications = fn(prev.notifications);
      return { ...prev, notifications, unreadCount: notifications.filter((n) => !n.readAt).length };
    });
  const markRead = async (body: { ids?: string[]; all?: boolean }) => {
    const now = new Date().toISOString();
    editInbox((list) => list.map((n) => (!n.readAt && (body.all || body.ids?.includes(n.id)) ? { ...n, readAt: now } : n)));
    try {
      await client.splits.markNotificationsRead(orgId, body);
    } finally {
      await queryClient.invalidateQueries({ queryKey: ["splitNotifications", orgId] });
    }
  };
  const clearNotifications = async (body: { ids?: string[]; read?: boolean }) => {
    editInbox((list) => list.filter((n) => !(body.ids?.includes(n.id) || (body.read && n.readAt))));
    try {
      await client.splits.clearNotifications(orgId, body);
    } catch (err) {
      showError(errText(err, "Could not clear that notification"));
    } finally {
      await queryClient.invalidateQueries({ queryKey: ["splitNotifications", orgId] });
    }
  };

  // Product admins (ADMIN_EMAILS on the server) get Account → Product analytics.
  const adminQuery = useApiQuery(
    ["splitAdminMe", orgId] as const,
    () => wrap(async () => (await client.splits.adminMe(orgId)).admin),
    { enabled: !!orgId },
  );
  const loadAnalytics = React.useCallback((days: number) => client.splits.adminAnalytics(orgId, days), [client, orgId]);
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

  // UG-3: a person's page asks for what the two of you share, as far back as one request goes.
  const friendFeedId = activeTab === "friend" && !selectedGroupId ? selectedFriendId : null;
  const expensesQuery = useApiQuery<SplitExpense[]>(
    friendFeedId ? ["splitExpenses", orgId, "friend", friendFeedId] : qk.splitExpenses(orgId, selectedGroupId ?? undefined),
    () =>
      wrap(
        async () =>
          (
            await client.splits.listExpenses(
              orgId,
              selectedGroupId ? { groupId: selectedGroupId } : friendFeedId ? { friendId: friendFeedId, limit: 250 } : {},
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

  const eventsQuery = useApiQuery<SplitEvent[]>(
    ["splitEvents", orgId, selectedGroupId ?? "none"],
    () => wrap(async () => (await client.splits.listEvents(orgId, selectedGroupId!)).events),
    { enabled: !!orgId && !!selectedGroupId },
  );

  const eventExpensesQuery = useApiQuery<SplitExpense[]>(
    ["splitExpenses", orgId, "event", openEventId ?? "none"],
    () => wrap(async () => (await client.splits.listExpenses(orgId, { eventId: openEventId!, limit: 250 })).expenses),
    { enabled: !!orgId && !!openEventId },
  );

  const activityQuery = useApiQuery(
    qk.splitActivity(orgId),
    () => wrap(async () => (await client.splits.listActivity(orgId)).items),
    { enabled: !!orgId && activeTab === "activity" },
  );

  // Unfiltered ledger for search + activity, whatever group is open.
  const everyExpenseQuery = useApiQuery(
    qk.splitExpenses(orgId),
    () => wrap(async () => (await client.splits.listExpenses(orgId, {})).expenses),
    { enabled: !!orgId && (searchOpen || addExpenseOpen || activeTab === "activity" || activeTab === "friends") },
  );

  // CH-2: Insights reads as far back as one request allows (the server's cap),
  // only while the page is open. Since CH-6 the page's totals come from
  // GET /splits/insights; this list is what it falls back to. Budgets are
  // worked out from this month's expenses in it.
  const insightsQuery = useApiQuery(
    ["splitExpenses", orgId, "insights"] as const,
    () => wrap(async () => (await client.splits.listExpenses(orgId, { limit: INSIGHTS_LIMIT })).expenses),
    { enabled: !!orgId && (insightsOpen || accountPage === "budgets") },
  );
  // BG-2: your monthly budgets, set from Account (CH-7). They are yours, whichever org is open.
  const budgetsQuery = useApiQuery(
    ["splitBudgets", orgId] as const,
    () => wrap(async () => await client.splits.listBudgets(orgId)),
    { enabled: !!orgId && accountPage === "budgets" },
  );

  const settlementsQuery = useApiQuery(
    ["splitSettlements", orgId, selectedGroupId ?? "all"] as const,
    () =>
      wrap(async () => (await client.splits.listSettlements(orgId, selectedGroupId ?? undefined)).settlements),
    { enabled: !!orgId },
  );

  const paymentCommentsQuery = useApiQuery(
    ["splitSettlementComments", orgId, openPaymentId ?? "none"] as const,
    () => wrap(async () => (await client.splits.listSettlementComments(orgId, openPaymentId!)).comments),
    { enabled: !!orgId && !!openPaymentId },
  );

  const handlesQuery = useApiQuery(
    ["splitPaymentHandles", orgId] as const,
    () => wrap(async () => (await client.splits.listPaymentHandles(orgId)).handles),
    { enabled: !!orgId },
  );
  const [shareRequest, setShareRequest] = React.useState<ShareRequestTarget | null>(null);
  /** PQ-6: the group whose Remind everyone is open. */
  const [remindGroupId, setRemindGroupId] = React.useState<string | null>(null);
  // PQ-3: the payment requests you shared with people who haven't joined.
  const requestsQuery = useApiQuery(
    ["splitPaymentRequests", orgId] as const,
    () => wrap(async () => (await client.splits.listPaymentRequests(orgId)).requests),
    { enabled: !!orgId && (activeTab === "friend" || !!shareRequest || !!remindGroupId) },
  );
  const [upiPromptOpen, setUpiPromptOpen] = React.useState(false);
  const [upiDraft, setUpiDraft] = React.useState("");
  const [upiError, setUpiError] = React.useState<string | null>(null);
  // First visit: offer to add your UPI ID once (skippable, remembered on this device).
  React.useEffect(() => {
    if (!handlesQuery.data || !balancesQuery.data) return;
    const me = balancesQuery.data.actorUserId;
    if (handlesQuery.data.some((h) => h.userId === me)) return;
    try {
      if (window.localStorage.getItem("opensplit.upiPrompted")) return;
      window.localStorage.setItem("opensplit.upiPrompted", "1");
    } catch {
      return;
    }
    setUpiPromptOpen(true);
  }, [handlesQuery.data, balancesQuery.data]);

  const recurringQuery = useApiQuery(
    qk.splitRecurring(orgId),
    () => wrap(async () => (await client.splits.listRecurring(orgId)).rules),
    { enabled: !!orgId && activeTab === "recurring" },
  );

  const historyQuery = useApiQuery(
    ["splitExpenseHistory", orgId, detailExpense?.id ?? "none"] as const,
    () => wrap(async () => (await client.splits.listExpenseHistory(orgId, detailExpense!.id)).history),
    { enabled: !!orgId && !!detailExpense },
  );

  const commentsQuery = useApiQuery(
    qk.splitComments(orgId, detailExpense?.id ?? "none"),
    () => wrap(async () => (await client.splits.listComments(orgId, detailExpense!.id)).comments),
    { enabled: !!orgId && !!detailExpense },
  );

  const groupIdsForTabs = (groupsQuery.data ?? []).map((g) => g.id);
  const perGroupBalances = useQueries({
    queries: groupIdsForTabs.map((gid) => ({
      queryKey: qk.splitGroupBalances(orgId, gid),
      queryFn: () => client.splits.getGroupBalances(orgId, gid),
      enabled: !!orgId && (activeTab === "groups" || activeTab === "friends" || activeTab === "friend" || activeTab === "dashboard"),
    })),
  });

  React.useEffect(() => {
    if (balancesQuery.data) setLastSync(new Date());
  }, [balancesQuery.data]);

  const invalidateAll = React.useCallback(async () => {
    if (!orgId) return;
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["splitGroups", orgId] }),
      queryClient.invalidateQueries({ queryKey: ["splitBalances", orgId] }),
      queryClient.invalidateQueries({ queryKey: ["splitExpenses", orgId] }),
      queryClient.invalidateQueries({ queryKey: ["splitGroupBalances", orgId] }),
      queryClient.invalidateQueries({ queryKey: ["splitActivity", orgId] }),
      queryClient.invalidateQueries({ queryKey: ["splitRecurring", orgId] }),
      queryClient.invalidateQueries({ queryKey: ["splitSettlements", orgId] }),
      queryClient.invalidateQueries({ queryKey: ["splitExpenseHistory", orgId] }),
      queryClient.invalidateQueries({ queryKey: ["splitEvents", orgId] }),
      queryClient.invalidateQueries({ queryKey: ["splitPaymentRequests", orgId] }),
    ]);
  }, [queryClient, orgId]);

  // A toast for each new activity from someone else (live or on refresh).
  // The first load only remembers what's there.
  const seenNotifs = React.useRef<Set<string> | null>(null);
  React.useEffect(() => {
    const list = (notificationsQuery.data?.notifications ?? []) as AppNotification[];
    if (!notificationsQuery.data) return;
    if (seenNotifs.current === null) {
      seenNotifs.current = new Set(list.map((n) => n.id));
      return;
    }
    const fresh = list.filter((n) => !n.readAt && !seenNotifs.current!.has(n.id));
    for (const n of list) seenNotifs.current.add(n.id);
    if (fresh.length === 1) showToast(fresh[0]!.title);
    else if (fresh.length > 1) showToast(`${fresh.length} new updates in your groups`);
  }, [notificationsQuery.data, showToast]);

  // Live channel (realtime-sync): refresh exactly what an event touched.
  const liveStatus = useRealtime(target.url, token, (m) => {
    if (!orgId) return;
    const inv = (queryKey: readonly unknown[]) => void queryClient.invalidateQueries({ queryKey });
    const money = () => {
      inv(["splitBalances", orgId]);
      if (m.groupId) inv(qk.splitGroupBalances(orgId, m.groupId));
      else inv(["splitGroupBalances", orgId]);
      inv(qk.splitActivity(orgId));
    };
    switch (m.type) {
      case "expense.added":
      case "expense.updated":
      case "expense.deleted":
        inv(["splitExpenses", orgId]);
        if (m.id) inv(["splitExpenseHistory", orgId, m.id]);
        money();
        break;
      case "payment.added":
      case "payment.deleted":
        inv(["splitSettlements", orgId]);
        inv(["splitPaymentRequests", orgId]);
        money();
        break;
      // PQ-3: a payment request was shared, opened or answered. No money moved.
      case "request.changed":
        inv(["splitPaymentRequests", orgId]);
        break;
      case "comment.added":
        if (m.id) {
          inv(qk.splitComments(orgId, m.id));
          inv(["splitSettlementComments", orgId, m.id]);
        }
        inv(qk.splitActivity(orgId));
        break;
      case "group.changed":
      case "member.joined":
        inv(["splitGroups", orgId]);
        inv(["splitEvents", orgId]);
        money();
        break;
      default:
        // "reset" (too much missed) or anything new: reload everything.
        void invalidateAll();
    }
    // Someone else's action lands a notification; the toast comes from it.
    inv(["splitNotifications", orgId]);
  });

  const groups = groupsQuery.data ?? [];
  const personalGroup = groups.find((g) => g.type === "personal") ?? null;
  const sharedGroups = groups.filter((g) => g.type !== "personal");
  const groupNames = React.useMemo(() => new Map(groups.map((g) => [g.id, g.name] as const)), [groups]);
  const selectedGroup: SplitGroup | null = React.useMemo(
    () => groups.find((g) => g.id === selectedGroupId) ?? null,
    [groups, selectedGroupId],
  );
  // Inside Personal there is nobody to settle with or invite.
  const isPersonalView = activeTab === "group" && selectedGroup?.type === "personal";

  const actorUserId = balancesQuery.data?.actorUserId ?? profileQuery.data?.id ?? "me";
  const myEmail = profileQuery.data?.email?.trim().toLowerCase() ?? null;
  void myEmail;
  const myAvatarUrl = (profileQuery.data as { avatarUrl?: string | null } | undefined)?.avatarUrl ?? null;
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
    map.set(actorUserId, { userId: actorUserId, displayName: `${actorName} (You)`, avatarColor: "#8a5a00" });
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
    for (const f of balancesQuery.data?.friends ?? []) {
      if (!map.has(f.userId)) {
        map.set(f.userId, { userId: f.userId, displayName: f.displayName, avatarColor: f.avatarColor });
      }
    }
    return [...map.values()];
  }, [groups, actorUserId, actorName, balancesQuery.data]);

  /** Put a just-saved expense into the lists on screen before the refetch lands. */
  const showExpenseNow = (expense: SplitExpense) => {
    for (const [key, list] of queryClient.getQueriesData<SplitExpense[]>({ queryKey: ["splitExpenses", orgId] })) {
      const scope = key[2];
      if (!Array.isArray(list)) continue;
      if (scope === "friend" ? !bothIn(expense, actorUserId, String(key[3])) : key.length !== 3 || (scope !== "all" && scope !== expense.groupId)) continue;
      if (list.some((e) => e.id === expense.id)) continue;
      queryClient.setQueryData<SplitExpense[]>(key, [expense, ...list]);
    }
  };

  const handleCreateGroup = async (payload: CreateSplitGroupRequest) =>
    once("createGroup", payload, async (idempotencyKey) => {
      const res = await client.splits.createGroup(orgId, payload, { idempotencyKey });
      // On screen now; the lists catch up in the background.
      queryClient.setQueryData<SplitGroup[]>(qk.splitGroups(orgId), (prev) =>
        prev && !prev.some((g) => g.id === res.group.id) ? [res.group, ...prev] : prev,
      );
      void invalidateAll();
      setSelectedGroupId(res.group.id);
      setActiveTab("group");
      showToast(`Created "${res.group.name}"`);
      return res.group;
    });


  const handleCreateExpense = async (
    payload: CreateSplitExpenseRequest,
    recurring?: { cadence: RecurringCadence; nextRunDate: string } | null,
    billId?: string | null,
  ) => {
    if (editingExpense) {
      const { groupId: _groupId, ...rest } = payload;
      void _groupId;
      await once(`updateExpense:${editingExpense.id}`, rest, (idempotencyKey) =>
        client.splits.updateExpense(orgId, editingExpense.id, rest, { idempotencyKey }),
      );
      void invalidateAll();
      setDetailExpense(null);
      showToast(`Updated "${payload.description}"`);
      return;
    }
    // SV-2: write it down, show its row and the new balances, and close the
    // window into the row; the save finishes behind it.
    const sig = JSON.stringify([payload, billId]);
    if (lastAdd.current.sig === sig && Date.now() - lastAdd.current.at < 1500) return; // a double tap
    lastAdd.current = { sig, at: Date.now() };
    const solo = isSolo(payload, actorUserId);
    const id = newExpenseId();
    const item: OutboxItem = {
      id,
      orgId,
      // Spending with nobody else goes to your Personal space, never a balance.
      payload: { ...payload, id, groupId: payload.groupId || (solo ? personalGroup?.id : null) || null },
      billId: billId ?? null,
      recurring: recurring ?? null,
      state: "saving",
      reason: "",
      tries: 0,
      createdAt: new Date().toISOString(),
    };
    const window_ = document.querySelector("[data-add-expense]")?.getBoundingClientRect();
    outbox.add(item);
    lastSplit.current = { at: Date.now(), groupId: item.payload.groupId ?? null, people: item.payload.groupId ? [] : othersIn(outboxRow(item, actorUserId), actorUserId) };
    haptic("tap");
    announce(`Saving ${payload.description}`);
    const row = outboxRow(item, actorUserId);
    const to = landing(
      row,
      actorUserId,
      { tab: activeTab, groupId: selectedGroupId, friendId: selectedFriendId, eventId: openEventId, covered: insightsOpen || !!accountPage || searchOpen },
      (uid) => friends.some((f) => f.userId === uid),
    );
    // A new Personal space has no page until the server has made it.
    if (to && !(solo && !row.groupId)) {
      setAccountPage(null);
      setSearchOpen(false);
      setDetailExpense(null);
      if (to.page === "group") goGroup(to.id);
      else if (to.page === "friend") goFriend(to.id);
      else goTab("all");
    }
    if (window_) setFlight({ expense: row, from: { left: window_.left, top: window_.top, width: window_.width, height: window_.height } });
  };

  const lastAdd = React.useRef({ sig: "", at: 0 });
  /** AP-1: where the last split went, for the next one. In memory only. */
  const lastSplit = React.useRef<LastSplit | null>(null);
  const [flight, setFlight] = React.useState<Flight | null>(null);
  /** Said to a screen reader, politely. */
  const [spoken, announce] = React.useState("");

  const outbox = useOutbox(balancesQuery.data?.actorUserId ?? null, {
    send: async (item, saved) => {
      let { payload } = item;
      let as = item.savedAs;
      const org = item.orgId;
      if (!as) {
        if (!payload.groupId && isSolo(payload, actorUserId)) {
          const pg = await client.splits.ensurePersonal(org);
          payload = { ...payload, groupId: pg.group.id };
        }
        const { expense } = await client.splits.createExpense(org, payload, { idempotencyKey: item.id });
        showExpenseNow(expense);
        as = { expenseId: expense.id, groupId: expense.groupId };
        saved(as);
      }
      if (item.billId) {
        // The expense is saved either way; a receipt that can't be linked just stays in Bills.
        await client.splits.linkBill(org, item.billId, as.expenseId).catch(() => undefined);
        void queryClient.invalidateQueries({ queryKey: ["splitBills", org] });
      }
      if (item.recurring) {
        const { id: _once, ...template } = payload;
        void _once;
        await client.splits.createRecurring(
          org,
          {
            groupId: as.groupId,
            description: payload.description,
            cadence: item.recurring.cadence,
            nextRunDate: item.recurring.nextRunDate,
            expenseTemplate: { ...template, groupId: as.groupId },
            firstExpenseId: as.expenseId,
          },
          { idempotencyKey: `${item.id}-recurring` },
        );
      }
    },
    refresh: invalidateAll,
    explain: (err) => {
      const status = (err as { status?: number } | null)?.status;
      if (typeof navigator !== "undefined" && navigator.onLine === false) return "no internet";
      if (status === 401) return "sign in again";
      return status && status >= 400 && status < 500 ? errText(err, "SplitEco refused it") : "SplitEco can't be reached";
    },
    onSaved: (item) => {
      announce(`${item.payload.description} saved`);
      if (!rowOnScreen(item.id)) showToast(`"${item.payload.description}" saved`);
    },
    onStopped: (item, how) => {
      if (item.savedAs) {
        if (how === "refused") showError(`"${item.payload.description}" was added, but repeating it could not be set up.`);
        return;
      }
      announce(`${item.payload.description} isn't saved yet: ${item.reason}`);
      if ((how === "refused" || item.tries === 1) && !rowOnScreen(item.id)) showError(`"${item.payload.description}" isn't saved yet: ${item.reason}`);
    },
  });
  /** A split has a page of its own once the server has it. */
  const openSaved = (e: SplitExpense) => {
    const item = waitingById.get(e.id);
    if (item && !item.savedAs) return showToast(item.state === "saving" ? "Still saving" : `Not saved yet: ${item.reason}`);
    setDetailExpense(e);
  };
  /** Bring a split back into the Add expense window, as it was typed. */
  const reopenWaiting = (item: OutboxItem) => {
    outbox.discard(item.id);
    lastAdd.current = { sig: "", at: 0 };
    setCopyingExpense(outboxRow(item, actorUserId));
    setReopening(true);
    setAddExpenseOpen(true);
  };
  const [reopening, setReopening] = React.useState(false);
  const waitingById = new Map(outbox.items.map((i) => [i.id, i] as const));
  const rowSave = (id: string): RowSave | undefined => {
    const item = waitingById.get(id);
    if (item && !item.savedAs) return item.state;
    return outbox.justSaved.has(id) ? "saved" : undefined;
  };
  // Rows the server's lists don't have yet; once saved, showExpenseNow has put them there.
  const waitingRows = outbox.items.filter((i) => i.orgId === orgId && !i.savedAs).map((i) => outboxRow(i, actorUserId));
  /** Those the balances on screen don't have either. */
  const uncounted = outbox.items.filter((i) => i.fresh && i.orgId === orgId && i.state !== "refused" && i.payload.status !== "open").map((i) => outboxRow(i, actorUserId));

  const handleDeletePayment = async (settlementId: string) => {
    if (!(await askConfirm("Delete this payment?", "Balances will go back to what they were before it. You can undo this right after.", "Delete payment"))) return;
    try {
      await client.splits.deleteSettlement(orgId, settlementId);
    } catch (err) {
      showError(errText(err, "Could not delete the payment. Try again."));
      return;
    }
    setOpenPaymentId(null);
    void invalidateAll();
    showUndoPayment("Payment deleted", settlementId);
  };

  const handleRestorePayment = async (settlementId: string) => {
    try {
      await client.splits.deleteSettlement(orgId, settlementId, true);
    } catch (err) {
      showError(errText(err, "Could not restore the payment."));
      return;
    }
    void invalidateAll();
    showToast("Payment restored");
  };

  const handleRecurring = async (ruleId: string, body: RecurringChange) => {
    await client.splits.updateRecurring(orgId, ruleId, body);
    void invalidateAll();
    showToast(
      body.active === false ? "Recurring expense paused" : body.active ? "Recurring expense resumed" : "Recurring expense updated",
    );
  };

  const handleDeleteRecurring = async (ruleId: string) => {
    await client.splits.deleteRecurring(orgId, ruleId);
    void invalidateAll();
    showToast("Recurring expense deleted");
  };

  const errText = (err: unknown, fallback: string) => apiMessage(err, fallback);

  const handleRemoveMember = async (groupId: string, userId: string, name: string) => {
    const leaving = userId === actorUserId;
    const ok = await askConfirm(
      leaving ? "Leave this group?" : `Remove ${name}?`,
      leaving
        ? "You will stop seeing this group. You can only leave once you are settled up in it."
        : `${name} will be removed from this group. Only people who are settled up can be removed.`,
      leaving ? "Leave group" : "Remove",
    );
    if (!ok) return;
    try {
      await client.splits.removeGroupMember(orgId, groupId, userId);
    } catch (err) {
      showError(errText(err, leaving ? "Could not leave the group" : `Could not remove ${name}`));
      return;
    }
    void invalidateAll();
    if (leaving) goTab(isPhone ? "groups" : "dashboard");
    showToast(leaving ? "You left the group" : `Removed ${name}`);
  };

  const handleRemoveFriend = async (userId: string, name: string) => {
    if (!(await askConfirm(`Remove ${name} from your friends list?`, `Past expenses with ${name} stay. ${name} just won't appear in your friends list.`, "Remove"))) return false;
    try {
      await client.splits.removeFriend(orgId, userId);
    } catch (err) {
      showError(errText(err, `Could not remove ${name}`));
      return false;
    }
    void invalidateAll();
    goTab(isPhone ? "friends" : "dashboard");
    showToast(`Removed ${name}`);
    return true;
  };

  const handleSaveGroup = async (groupId: string, body: UpdateSplitGroupRequest) => {
    await client.splits.updateGroup(orgId, groupId, body);
    void invalidateAll();
    showToast("Group settings saved");
  };

  const handleDeleteGroup = async (groupId: string) => {
    await client.splits.archiveGroup(orgId, groupId);
    await invalidateAll();
    goTab(window.matchMedia("(max-width: 767px)").matches ? "groups" : "dashboard");
    showToast("Group deleted");
  };

  const handleSettleUp = async (payload: CreateSplitSettlementRequest) => {
    await once("createSettlement", payload, async (idempotencyKey) => {
      await client.splits.createSettlement(orgId, payload, { idempotencyKey });
      void invalidateAll();
      showToast("Payment recorded");
    });
  };

  const handleDeleteExpense = async (expenseId: string, opts?: { deleteReceipt: boolean }) => {
    for (const [key, list] of queryClient.getQueriesData<SplitExpense[]>({ queryKey: ["splitExpenses", orgId] })) {
      if (Array.isArray(list) && list.some((e) => e.id === expenseId)) {
        queryClient.setQueryData<SplitExpense[]>(key, list.filter((e) => e.id !== expenseId));
      }
    }
    await client.splits.deleteExpense(orgId, expenseId, false, { deleteReceipt: !!opts?.deleteReceipt });
    void queryClient.invalidateQueries({ queryKey: ["splitBills", orgId] });
    void invalidateAll();
    showToast("Expense deleted", expenseId);
  };

  const handleRestoreExpense = async (expenseId: string) => {
    await client.splits.deleteExpense(orgId, expenseId, true);
    void invalidateAll();
    showToast("Expense restored");
  };

  const handleAddComment = async (expenseId: string, body: string) => {
    await once(`comment:${expenseId}`, body, (idempotencyKey) =>
      client.splits.addComment(orgId, expenseId, { body, authorName: actorName }, { idempotencyKey }),
    );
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
    void invalidateAll();
    showToast("Added member to group");
  };


  // The small "Join a group" boxes hand the code to the Join page, which previews it.
  const handleJoinInvite = (e: React.FormEvent) => {
    e.preventDefault();
    const code = parseInvite(inviteCodeInput);
    if (!code) return;
    setInviteCodeInput("");
    setShowJoinInvite(false);
    openJoin(code);
  };

  /** Share the personal invite for someone who hasn't joined: opening it joins as them. */
  const handleInvitePerson = async (groupId: string, userId: string, name: string) => {
    let code: string;
    try {
      code = (await client.splits.createPersonInvite(orgId, groupId, userId)).invite.code;
    } catch (err) {
      showError(errText(err, `Could not make ${name}'s invite`));
      return;
    }
    const groupName = (groupsQuery.data ?? []).find((g) => g.id === groupId)?.name ?? "our group";
    const link = joinUrl(code);
    const text = `Hi ${name}, join "${groupName}" on SplitEco to see what we've split: ${link}`;
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: `Join ${groupName}`, text });
        return;
      } catch {
        /* closed the share sheet: fall back to copying */
      }
    }
    await navigator.clipboard.writeText(text).catch(() => undefined);
    showToast(`${name}'s invite link copied — send it to them`);
  };


  const handleCopyInvite = (inviteCode: string) => {
    const g = (groupsQuery.data ?? []).find((x) => x.inviteCode === inviteCode);
    if (g) setInviteGroupId(g.id);
  };

  const joinFromSheet = async (code: string, claimUserId: string | null) => {
    const res = await once("join", code, (idempotencyKey) => client.splits.joinInvite(orgId, code, claimUserId, { idempotencyKey }));
    setJoinOpen(false);
    setJoinCode(null);
    await invalidateAll();
    goGroup(res.group.id);
    showToast(claimUserId ? `Joined "${res.group.name}" — their history is now yours` : `Joined "${res.group.name}"`);
  };

  const handleExportCsv = async (groupId?: string, format: "csv" | "splitwise" = "csv") => {
    const qs = new URLSearchParams({ format });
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
    a.download =
      format === "splitwise"
        ? `${(groups.find((g) => g.id === groupId)?.name ?? "group").replace(/[^\w.-]+/g, "_")}_export.csv`
        : groupId
          ? `opensplit-${groupId}.csv`
          : "opensplit-ledger.csv";
    a.click();
    URL.revokeObjectURL(dlUrl);
    showToast("Exported CSV ledger");
  };

  // Desktop keyboard shortcuts. The handler is refreshed every render (below);
  // the listener is registered once.
  const shortcutRef = React.useRef<(e: KeyboardEvent) => void>(() => {});
  const gPending = React.useRef(false);
  const [shortcutsOpen, setShortcutsOpen] = React.useState(false);
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => shortcutRef.current(e);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Deep links (mcp-worker's settle_up_link): `?group=<id>` or `?friend=<id>`
  // opens that group or friend; `settle=1` then opens Settle up once its
  // balances are in. Read once, then dropped from the address. The step runs
  // after every render (refreshed below, past the loading return).
  const deepLink = React.useRef<{
    group: string | null;
    friend: string | null;
    expense: string | null;
    settle: boolean;
    stage: "open" | "expense" | "settle" | "done";
  } | null>(null);
  if (deepLink.current === null && typeof window !== "undefined") {
    const q = new URLSearchParams(window.location.search);
    const group = q.get("group");
    const friend = q.get("friend");
    const settle = q.get("settle") === "1";
    // MB-5: a tapped notification opens its expense inside the group.
    // UG-3: one without a group is named alone.
    const expense = q.get("expense");
    deepLink.current = { group, friend, expense, settle, stage: group || friend || expense || settle ? "open" : "done" };
  }
  const deepLinkStep = React.useRef<() => void>(() => {});
  React.useEffect(() => deepLinkStep.current());

  // Phone pull-to-refresh on the main scroller.
  const [pull, setPull] = React.useState(0);
  const [refreshing, setRefreshing] = React.useState(false);
  const pullStart = React.useRef<number | null>(null);

  const held = useHeld(new Map([["org", balancesQuery.data]]), uncounted.length > 0).get("org")!;
  const balances = held.value && held.held ? addToBalances(held.value, uncounted) : held.value;
  // MB-7: the phone app's home-screen widget shows the same "Overall" line.
  React.useEffect(() => {
    if (!balances || !orgId) return;
    updateWidget({ apiBase: target.url, orgId, lines: widgetLines(balances.overallBalances, formatCents) });
  }, [balances, orgId, target.url]);
  const inThisList = (e: SplitExpense) =>
    friendFeedId ? bothIn(e, actorUserId, friendFeedId) : !selectedGroupId || e.groupId === selectedGroupId;
  // Each group's balances, with the splits that are still saving added in.
  const heldGroups = useHeld(
    new Map<string, GroupBalancesResponse | null | undefined>([
      ...groupIdsForTabs.map((gid, i) => [gid, perGroupBalances[i]?.data] as const),
      ...(selectedGroupId ? [[selectedGroupId, groupBalancesQuery.data] as const] : []),
    ]),
    uncounted.length > 0,
  );
  const shownGroupBalances = new Map<string, GroupBalancesResponse>();
  for (const [gid, g] of heldGroups) if (g.value) shownGroupBalances.set(gid, g.held ? addToGroupBalances(g.value, uncounted) : g.value);
  const groupBalances = selectedGroupId ? (shownGroupBalances.get(selectedGroupId) ?? null) : null;
  const transfersByGroup = new Map(
    groupIdsForTabs.map((gid) => [gid, shownGroupBalances.get(gid)?.transfers ?? []] as const),
  );
  const loadedGroupBalances = new Set(groupIdsForTabs.filter((_, i) => perGroupBalances[i]?.data));
  // A page opened for the first time starts from what the full list already holds, so it is never blank.
  const known = expensesQuery.data ?? queryClient.getQueryData<SplitExpense[]>(qk.splitExpenses(orgId))?.filter(inThisList) ?? null;
  const allExpenses = withWaiting(known ?? [], waitingRows, inThisList);
  const eventExpenses = (id: string) =>
    withWaiting(eventExpensesQuery.data ?? allExpenses.filter((e) => e.eventId === id), waitingRows, (e) => e.eventId === id);
  const everyExpense = everyExpenseQuery.data ? withWaiting(everyExpenseQuery.data, waitingRows, () => true) : null;
  const last = lastSplit.current;
  const addStart = startPlace(
    { groupId: selectedGroupId, friendId: friendFeedId },
    last?.groupId && !groups.some((g) => g.id === last.groupId) ? null : last,
    Date.now(),
  );
  const groupEvents = eventsQuery.data ?? [];
  const eventsById = new Map(groupEvents.map((ev) => [ev.id, ev] as const));
  const openEvent = openEventId ? (eventsById.get(openEventId) ?? null) : null;
  const friends = balances?.friends ?? [];
  const selectedFriend = friends.find((f) => f.userId === selectedFriendId) ?? null;
  const expenses =
    activeTab === "friend" && selectedFriend
      ? allExpenses.filter((e) => bothIn(e, actorUserId, selectedFriend.userId))
      : allExpenses;
  const payments = (settlementsQuery.data ?? []).filter((p) =>
    activeTab === "friend" && selectedFriend
      ? betweenYou(p, actorUserId, selectedFriend.userId)
      : true,
  );
  // Splitwise lists payments in the same month-grouped feed as expenses.
  const openSplitCount = React.useMemo(
    () => expenses.filter((e) => e.status === "open").length,
    [expenses],
  );
  // Keep an open detail drawer in sync when RealtimeHub delivers live Open split edits or finalization.
  React.useEffect(() => {
    setDetailExpense((cur) => {
      if (!cur) return cur;
      const fresh = expenses.find((e) => e.id === cur.id);
      return fresh && fresh !== cur ? fresh : cur;
    });
  }, [expenses]);

  const goTab = (t: TabId) => {
    setInsightsOpen(false);
    setFeedFilter(NO_FEED_FILTER);
    setActiveTab(t);
    setSelectedGroupId(null);
    setSelectedFriendId(null);
  };

  // MB-22: Back (Android's, a browser's, an edge swipe) closes what is in
  // front, one step at a time, and only leaves the app from Home. Outermost
  // first: a tab away from Home, the page open inside a tab, pages that slide
  // over it, then sheets and dialogs. The Add expense sheet lists itself and
  // its own inner steps (add-expense-sheet.tsx).
  const homeTab: TabId = isPhone ? "friends" : "dashboard";
  const closeInsights = () => {
    setInsightsOpen(false);
    setInsightsStart(null);
  };
  // IV-2: Home slides aside for a quick look at Insights.
  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const slideAside = useSlideAside(
    rootRef,
    !orgLoading &&
      !!org &&
      activeTab === homeTab &&
      (everyExpenseQuery.data?.length ?? 0) > 0 &&
      ![insightsOpen, !!accountPage, searchOpen, notifOpen, !!detailExpense, addExpenseOpen, createGroupOpen, joinOpen, importOpen, menuOpen, !!settleChoices, !!settlePrefill].some(Boolean),
  );
  const openFullInsights = (start: typeof insightsStart = null) => {
    setInsightsStart(start);
    setInsightsOpen(true);
  };
  // OL-14: Personal is a tab of its own, so Back from it goes Home, not to Groups.
  const insideTab = (activeTab === "group" && !isPersonalView) || activeTab === "friend" || activeTab === "recurring" || activeTab === "all";
  useBackLayers([
    [activeTab !== homeTab, () => goTab(homeTab)],
    [insideTab, () => goTab(activeTab === "group" ? "groups" : activeTab === "friend" ? "friends" : "account")],
    [!!accountPage, () => setAccountPage(null)],
    [!!groupPanel, () => setGroupPanel(null)],
    [eventsOpen, () => setEventsOpen(false)],
    [!!openEventId, () => setOpenEventId(null)],
    [slideAside.open, slideAside.close],
    [insightsOpen, closeInsights],
    [notifOpen, () => setNotifOpen(false)],
    [searchOpen, () => setSearchOpen(false)],
    [!!openPaymentId, () => setOpenPaymentId(null)],
    [!!detailExpense, () => setDetailExpense(null)],
    [!!settingsGroup, () => setSettingsGroup(null)],
    [!!settingsFriendId, () => setSettingsFriendId(null)],
    [filterOpen, () => setFilterOpen(false)],
    [!!why, () => setWhy(null)],
    [!!inviteGroupId, () => setInviteGroupId(null)],
    [joinOpen, () => setJoinOpen(false)],
    [analyticsOpen, () => setAnalyticsOpen(false)],
    [!!recurringRule, () => setRecurringRule(null)],
    [importOpen, () => setImportOpen(false)],
    [createGroupOpen, () => setCreateGroupOpen(false)],
    [!!settleChoices, () => setSettleChoices(null)],
    [!!settlePrefill, () => setSettlePrefill(null)],
    [!!remindGroupId, () => setRemindGroupId(null)],
    [!!shareRequest, () => setShareRequest(null)],
    [upiPromptOpen, () => setUpiPromptOpen(false)],
    [menuOpen, () => setMenuOpen(false)],
    [shortcutsOpen, () => setShortcutsOpen(false)],
    [!!confirming, () => answerConfirm(false)],
  ]);

  // Hooks, so above the early return below: React needs the same hooks on
  // every render, and the launch screen renders first.
  // MB-29: log out promptly. The server gets a moment to end the session and
  // stop this phone's notifications (MB-5); a slow or absent answer can't hold us here.
  const [signingOut, setSigningOut] = React.useState(false);
  const signOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    await settleWithin([() => forgetPushOnSignOut(client, orgId), () => client.auth.logout()]);
    setToken(null);
    leavePage("/login");
  };

  const appReady = !orgLoading && !!org;
  // MB-10, iPhone app: the main navigation is a native UITabBar (system
  // Liquid Glass). The page's own bar stays laid out but invisible underneath,
  // so we can tell when a sheet covers that edge and step the native bar aside.
  const navTab: "friends" | "groups" | "personal" | "activity" | "account" | null =
    activeTab === "friends" || activeTab === "friend"
      ? "friends"
      : isPersonalView
        ? "personal"
        : activeTab === "groups" || activeTab === "group" || activeTab === "dashboard"
        ? "groups"
        : activeTab === "activity"
          ? "activity"
          : activeTab === "account" || activeTab === "all" || activeTab === "recurring"
            ? "account"
            : null;
  const [nativeTabs, setNativeTabs] = React.useState(false);
  // OL-9: which phone's look the website's bar takes. Read after mount, so the first paint matches the server's.
  const [iosLook, setIosLook] = React.useState(false);
  React.useEffect(() => {
    const ua = navigator.userAgent;
    setIosLook(/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1));
  }, []);
  const webNavRef = React.useRef<HTMLElement | null>(null);
  const nativeTabTap = React.useRef<(id: string) => void>(() => {});
  nativeTabTap.current = (id) => {
    if (id === "add") setAddExpenseOpen(true);
    else if (id === "personal") void openPersonal();
    else if (id === "friends" || id === "groups" || id === "activity" || id === "account") goTab(id);
  };
  React.useEffect(() => {
    if (!appReady || !hasNativeTabBar()) return;
    const tabs: NativeTab[] = [
      { id: "friends", title: "Home", icon: "house", selectedIcon: "house.fill" },
      { id: "groups", title: "Groups", icon: "person.2", selectedIcon: "person.2.fill" },
      { id: "personal", title: "Personal", icon: "wallet.pass", selectedIcon: "wallet.pass.fill" },
      { id: "activity", title: "Activity", icon: "waveform.path.ecg" },
      { id: "account", title: "Account", icon: "person.crop.circle", selectedIcon: "person.crop.circle.fill" },
    ];
    // Add is a separate button beside the bar, never a selected tab.
    const add: NativeTab = { id: "add", title: "Add", icon: "plus", label: "Add expense" };
    let live = true;
    const stop = onNativeTab((id) => nativeTabTap.current(id));
    void showNativeTabBar(tabs, navTab ?? undefined, add).then((h) => {
      if (live && h !== null) setNativeTabs(true);
    });
    return () => {
      live = false;
      stop();
      hideNativeTabBar();
    };
    // Once the page is up: later tab changes go through setNativeTabBar below.
  }, [appReady]);
  // The Add button beside the bar shows its label until the page scrolls down, as in Google's apps.
  const addCompact = React.useRef(false);
  const [webAddCompact, setWebAddCompact] = React.useState(false);
  React.useEffect(() => {
    addCompact.current = false;
    setWebAddCompact(false);
    if (nativeTabs && navTab) setNativeTabBar({ selected: navTab, compact: false });
  }, [nativeTabs, navTab, selectedGroupId, selectedFriendId]);
  React.useEffect(() => {
    let scroller: EventTarget | null = null;
    let from = 0;
    const onScroll = (e: Event) => {
      const el = e.target === document ? document.scrollingElement : e.target;
      if (!(el instanceof Element) || el.scrollHeight <= el.clientHeight) return;
      // The page only: a list inside a sheet or a menu says nothing about the button behind it.
      const page = document.querySelector("main");
      if (!page || !(el.contains(page) || page.contains(el))) return;
      const to = el.scrollTop;
      if (e.target !== scroller) {
        scroller = e.target;
        from = to;
        return;
      }
      const next = compactAfterScroll(from, to);
      if (next === null) return;
      from = to;
      if (next !== addCompact.current) {
        addCompact.current = next;
        if (nativeTabs) setNativeTabBar({ compact: next });
        else setWebAddCompact(next);
      }
    };
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => document.removeEventListener("scroll", onScroll, { capture: true });
  }, [nativeTabs]);
  React.useEffect(() => {
    const nav = webNavRef.current;
    if (!appReady || !nativeTabs || !nav) return;
    let frame = 0;
    let last: boolean | null = null;
    const check = () => {
      frame = 0;
      const covered = isCovered(nav);
      if (covered !== last) {
        last = covered;
        setNativeTabBar({ hidden: covered });
      }
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(check);
    };
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style"] });
    window.addEventListener("resize", schedule);
    // Sheets animate in and out: look again as they settle.
    const settle = window.setInterval(schedule, 400);
    schedule();
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", schedule);
      window.clearInterval(settle);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [appReady, nativeTabs]);

  // phone-sign-in PS-5: every account has a verified phone. One without (a new
  // Google account, an older email account) verifies one before the app opens.
  // Only when a way to verify is switched on; any failure lets you in.
  const [phoneGate, setPhoneGate] = React.useState<"checking" | "needed" | "ok">("checking");
  React.useEffect(() => {
    if (!appReady) return;
    let live = true;
    client.splits.getPhone(orgId).then(
      (r) => live && setPhoneGate(r.available && r.methods.length > 0 && !r.phone ? "needed" : "ok"),
      () => live && setPhoneGate("ok"),
    );
    return () => {
      live = false;
    };
  }, [appReady, client, orgId]);

  // Below every hook: a cold open (a shared group link, a notification) renders
  // this first and the page after, and both must call the same hooks.
  if (orgLoading || !org) return <LaunchScreen />;

  const handleNudgeOpenSplit = async (expenseId: string) => {
    if (!token) return;
    try {
      const res = await fetch(
        `${target.url}/v1/orgs/${encodeURIComponent(orgId)}/splits/expenses/${encodeURIComponent(expenseId)}/nudge`,
        {
          method: "POST",
          headers: { authorization: `Bearer ${token}` },
        },
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { data?: { nudged?: number } };
      const count = json.data?.nudged ?? 0;
      showToast(count > 0 ? `Nudged ${count} group member${count === 1 ? "" : "s"}` : "No unclaimed members to nudge");
    } catch (err) {
      showError(errText(err, "Could not send nudge"));
    }
  };
  const monthBuckets = (() => {
    type FeedItem =
      | { kind: "expense"; date: string; exp: SplitExpense }
      | { kind: "payment"; date: string; pay: SplitSettlement };
    const visibleExpenses = (
      activeTab === "group" && openSplitsOnly ? expenses.filter((e) => e.status === "open") : expenses
    ).filter((e) => expenseMatchesFilter(e, feedFilter));
    const visiblePayments =
      activeTab === "group" && openSplitsOnly ? [] : payments.filter((p) => paymentMatchesFilter(p, feedFilter));
    const items: FeedItem[] = [
      ...visibleExpenses.map((exp) => ({ kind: "expense" as const, date: exp.expenseDate, exp })),
      ...visiblePayments.map((pay) => ({ kind: "payment" as const, date: pay.settledAt, pay })),
    ].sort((a, b) => b.date.localeCompare(a.date));
    const labels = new Map(groupExpensesByMonth(expenses).map((b) => [b.monthKey, b.label]));
    const buckets = new Map<string, { monthKey: string; label: string; items: FeedItem[] }>();
    for (const it of items) {
      const key = it.date.slice(0, 7);
      if (!buckets.has(key)) {
        const [y, m] = key.split("-").map(Number);
        const label =
          labels.get(key) ??
          new Date(Date.UTC(y || 2026, (m || 1) - 1, 1)).toLocaleDateString(undefined, {
            month: "long",
            year: "numeric",
            timeZone: "UTC",
          });
        buckets.set(key, { monthKey: key, label, items: [] });
      }
      buckets.get(key)!.items.push(it);
    }
    return [...buckets.values()].sort((a, b) => b.monthKey.localeCompare(a.monthKey));
  })();

  const filterOptions = feedFilterOptions(expenses, payments);
  const filterCount = feedFilterCount(feedFilter);

  // "Why this amount?" for one balance line in the open group: what adds up to it.
  const openWhy = (t: { fromUserId: string; toUserId: string; currency: string; amountCents: number }) => {
    if (!selectedGroup) return;
    const iOwe = t.fromUserId === actorUserId;
    const otherId = iOwe ? t.toUserId : t.fromUserId;
    const otherName = shortName(memberNames.get(otherId) ?? "Someone");
    const title = iOwe
      ? `You owe ${otherName} ${formatCents(t.amountCents, t.currency)}`
      : `${otherName} owes you ${formatCents(t.amountCents, t.currency)}`;
    const base = {
      expenses: allExpenses,
      payments: settlementsQuery.data ?? [],
      me: actorUserId,
      currency: t.currency,
      // The list loads the latest 100 expenses; a longer history is summed into one closing row.
      mayBeIncomplete: allExpenses.length >= 100,
      nameOf: (uid: string) => shortName(memberNames.get(uid) ?? "someone"),
    };
    const groupName = selectedGroup.name;
    if (!selectedGroup.simplifyDebts) {
      const b = balanceBreakdown({ ...base, other: otherId, expectedCents: iOwe ? -t.amountCents : t.amountCents });
      setWhy({
        title,
        groupName,
        intro: `Everything between you and ${otherName} in this group adds up to it.`,
        rows: b.rows,
        totalLabel: iOwe ? `You owe ${otherName}` : `${otherName} owes you`,
        totalCents: b.totalCents,
        currency: t.currency,
      });
      return;
    }
    const net =
      balances?.groups.find((g) => g.groupId === selectedGroup.id)?.actorBalances.find((x) => x.currency === t.currency)?.amountCents ??
      (iOwe ? -t.amountCents : t.amountCents);
    const routes = (groupBalances?.transfers ?? [])
      .filter((x) => x.currency === t.currency && (x.fromUserId === actorUserId || x.toUserId === actorUserId))
      .map((x) => {
        const who = shortName(memberNames.get(x.fromUserId === actorUserId ? x.toUserId : x.fromUserId) ?? "someone");
        return `${formatCents(x.amountCents, x.currency)} ${x.fromUserId === actorUserId ? "to" : "from"} ${who}`;
      });
    const routeText = routes.length > 1 ? `${routes.slice(0, -1).join(", ")} and ${routes.at(-1)}` : (routes[0] ?? "");
    const b = balanceBreakdown({ ...base, other: null, expectedCents: net });
    setWhy({
      title,
      groupName,
      intro: `Simplify debts is on, so this group settles each person's total in the fewest payments, not expense by expense. ${routeText ? `Your total here is settled as ${routeText.replace(/\.$/, "")}. ` : ""}It adds up like this.`,
      rows: b.rows,
      totalLabel: net < 0 ? "You owe in total" : "You are owed in total",
      totalCents: b.totalCents,
      currency: t.currency,
    });
  };


  // Personal ↔ group: into a group splits equally with everyone there; back to
  // Personal only when nobody else is on the expense (it would change balances).
  const moveTargetsFor = (e: SplitExpense) => {
    if (!personalGroup) return [];
    // An expense stays in the space it was added in (UG-3): one a friend added can't move into yours.
    if (e.orgId !== personalGroup.orgId) return [];
    if (e.groupId === personalGroup.id) return sharedGroups.filter((g) => g.orgId === e.orgId).map((g) => ({ id: g.id, name: g.name }));
    const solo = [...e.shares, ...e.payers].every((x) => x.userId === actorUserId);
    return solo ? [{ id: personalGroup.id, name: "Personal" }] : [];
  };
  const moveExpense = async (e: SplitExpense, groupId: string) => {
    const target = groups.find((g) => g.id === groupId);
    if (!target) return;
    try {
      const { expense } = await client.splits.updateExpense(orgId, e.id, {
        groupId,
        splitMethod: "equal",
        paidByUserId: actorUserId,
        participants: target.members.map((m) => ({ userId: m.userId })),
      });
      setDetailExpense(expense);
      showToast(`Moved to ${target.type === "personal" ? "Personal" : target.name}`);
      void invalidateAll();
    } catch (err) {
      showError(errText(err, "Could not move the expense."));
    }
  };

  // Personal is made on first open, so nobody has an empty one they never asked for.
  const openPersonal = async () => {
    if (personalGroup) return goGroup(personalGroup.id);
    try {
      const { group } = await client.splits.ensurePersonal(orgId);
      await queryClient.invalidateQueries({ queryKey: qk.splitGroups(orgId) });
      goGroup(group.id);
    } catch (err) {
      showError(errText(err, "Could not open Personal."));
    }
  };
  /** Open an expense that is in no list on screen: an older one, or one without a group. It opens as a page of its own. */
  const openExpenseById = async (id: string) => {
    try {
      const { expense } = await client.splits.getExpense(orgId, id);
      setDetailOverlay(true);
      setDetailExpense(expense);
    } catch (err) {
      showError(errText(err, "Could not open the expense."));
    }
  };
  // An activity row opens its expense, loaded or not; a payment opens its group.
  const openActivity = async (item: SplitActivityItem, loaded: SplitExpense | undefined) => {
    if (loaded) return setDetailExpense(loaded);
    if (item.expenseId) return openExpenseById(item.expenseId);
    if (item.groupId) goGroup(item.groupId);
  };
  const goGroup = (id: string) => {
    setInsightsOpen(false);
    setGroupPanel(null);
    setEventsOpen(false);
    setOpenEventId(null);
    setOpenSplitsOnly(false);
    setFeedFilter(NO_FEED_FILTER);
    setActiveTab("group");
    setSelectedFriendId(null);
    setSelectedGroupId(id);
  };
  const goFriend = (id: string) => {
    setInsightsOpen(false);
    setFeedFilter(NO_FEED_FILTER);
    setActiveTab("friend");
    setSelectedGroupId(null);
    setSelectedFriendId(id);
  };
  // Tappable names and tags (TapName / TapGroup in kit.tsx) open through here.
  const openTargets: OpenTargets = {
    canOpenPerson: (uid) => uid === actorUserId || friends.some((f) => f.userId === uid),
    openPerson: (uid) => {
      setDetailExpense(null);
      setSettleChoices(null);
      if (uid === actorUserId) goTab("account");
      else goFriend(uid);
    },
    canOpenGroup: (gid) => groups.some((g) => g.id === gid),
    openGroup: (gid) => {
      setDetailExpense(null);
      setSettleChoices(null);
      goGroup(gid);
    },
  };



  // Splitwise: one open balance → straight to the payment; several → "Select a balance to settle".
  const handleSettleUpClick = () => {
    let options: SettleUpPrefill[] = [];
    if (activeTab === "group" && selectedGroup) {
      const all = groupBalances?.transfers ?? [];
      const mine = all.filter((t) => t.fromUserId === actorUserId || t.toUserId === actorUserId);
      options = (mine.length ? mine : all).map((t) => ({
        groupId: selectedGroup.id,
        fromUserId: t.fromUserId,
        fromName: t.fromUserId === actorUserId ? "You" : (memberNames.get(t.fromUserId) ?? "Someone"),
        toUserId: t.toUserId,
        toName: t.toUserId === actorUserId ? "You" : (memberNames.get(t.toUserId) ?? "Someone"),
        currency: t.currency,
        amountCents: t.amountCents,
      }));
      if (!options.length) return showToast("Everyone in this group is settled up!");
    } else {
      const pool = activeTab === "friend" && selectedFriend ? [selectedFriend] : friends;
      for (const f of pool) {
        for (const b of f.netBalances) {
          if (b.amountCents === 0) continue;
          const iOwe = b.amountCents < 0;
          options.push({
            groupId: f.sharedGroupIds[0] ?? null,
            fromUserId: iOwe ? actorUserId : f.userId,
            fromName: iOwe ? "You" : f.displayName,
            toUserId: iOwe ? f.userId : actorUserId,
            toName: iOwe ? f.displayName : "You",
            currency: b.currency,
            amountCents: Math.abs(b.amountCents),
          });
        }
      }
      if (!options.length) return showToast("You are all settled up!");
    }
    options.sort((a, b) => b.amountCents - a.amountCents);
    if (options.length === 1) setSettlePrefill(options[0]!);
    else setSettleChoices(options);
  };

  deepLinkStep.current = () => {
    const link = deepLink.current;
    if (!link || link.stage === "done") return;
    if (link.stage === "open") {
      if (link.group) {
        if (!groupsQuery.data) return;
        if (groupsQuery.data.some((g) => g.id === link.group)) goGroup(link.group);
        else link.settle = false;
      } else if (link.friend) {
        if (!balancesQuery.data) return;
        if (friends.some((f) => f.userId === link.friend)) goFriend(link.friend);
        else link.settle = false;
      }
      const url = new URL(window.location.href);
      for (const k of ["group", "friend", "settle", "expense"]) url.searchParams.delete(k);
      window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
      const groupOpened = !!link.group && !!groupsQuery.data?.some((g) => g.id === link.group);
      link.stage = link.expense && groupOpened ? "expense" : link.settle ? "settle" : "done";
      if (link.expense && !link.group) void openExpenseById(link.expense);
      return;
    }
    if (link.stage === "expense") {
      // Wait for the group's own expenses, not the list that was on screen before.
      if (selectedGroupId !== link.group || !expensesQuery.data || expensesQuery.loading) return;
      const e = allExpenses.find((x) => x.id === link.expense);
      if (e) setDetailExpense(e);
      link.stage = "done";
      return;
    }
    // "settle": wait for what handleSettleUpClick reads.
    if (link.group ? !(selectedGroup && groupBalances) : !balancesQuery.data) return;
    if (link.friend && !selectedFriend) return;
    link.stage = "done";
    handleSettleUpClick();
  };


  // "Rahul owes you $20 in "Goa"" lines, from each group's simplified transfers.
  const friendGroupLines = (f: (typeof friends)[number]) =>
    f.sharedGroupIds.flatMap((gid) =>
      (transfersByGroup.get(gid) ?? [])
        .filter(
          (t) =>
            (t.fromUserId === f.userId && t.toUserId === actorUserId) ||
            (t.toUserId === f.userId && t.fromUserId === actorUserId),
        )
        .map((t) => {
          const g = groups.find((x) => x.id === gid)?.name ?? "a group";
          return t.toUserId === actorUserId
            ? `${f.displayName} owes you ${formatCents(t.amountCents, t.currency)} for "${g}"`
            : `You owe ${f.displayName} ${formatCents(t.amountCents, t.currency)} for "${g}"`;
        }),
    );

  // UG-3: the open person's balance, part by part: each shared group, and everything without one.
  const friendLines =
    activeTab === "friend" && selectedFriend && expensesQuery.data && settlementsQuery.data
      ? pairLines({
          me: actorUserId,
          other: selectedFriend.userId,
          net: selectedFriend.netBalances,
          groups: selectedFriend.sharedGroupIds.map((gid) => ({
            name: groups.find((g) => g.id === gid)?.name ?? "a group",
            transfers: loadedGroupBalances.has(gid) ? (transfersByGroup.get(gid) ?? []) : null,
          })),
          expenses,
          payments,
        })
      : [];

  const upiOf = (userId: string) => handlesQuery.data?.find((h) => h.userId === userId)?.upiId ?? null;
  const saveUpi = async (userId: string, upiId: string | null) => {
    await client.splits.setPaymentHandle(orgId, userId, upiId);
    await queryClient.invalidateQueries({ queryKey: ["splitPaymentHandles", orgId] });
  };

  const handleRemind = async (name: string, amountCents: number, currency: string, userId?: string, groupId?: string | null) => {
    // Someone who hasn't joined gets the card and its link (PQ-3); a SplitEco user gets an in-app reminder.
    if (userId?.startsWith("frn_")) {
      setSettlePrefill(null);
      setShareRequest({ userId, name, currency, amountCents });
      return;
    }
    if (userId) {
      try {
        const remind = { toUserId: userId, groupId: groupId ?? null, amountCents, currency };
        const r = await once("remind", remind, (idempotencyKey) => client.splits.sendReminder(orgId, remind, { idempotencyKey }));
        if (r.sent) {
          showToast(`Reminder sent to ${name}`);
          return;
        }
      } catch (err) {
        const msg = errText(err, "");
        if (/rate|hour|429/i.test(msg)) {
          showToast(`You already reminded ${name} in the last hour`);
          return;
        }
      }
    }
    const myUpi = upiOf(actorUserId);
    const payLine =
      myUpi && currency === "INR"
        ? `\nPay me by UPI: ${myUpi}` // an ID, not a link: payment apps refuse links that pay a person
        : "";
    const text = `Hi ${name}! Just a reminder that you owe me ${formatCents(amountCents, currency)} on SplitEco. Thanks!${payLine}`;
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ title: "SplitEco reminder", text });
        return;
      }
    } catch {
      return; // share sheet dismissed
    }
    await navigator.clipboard.writeText(text);
    showToast(`Reminder for ${name} copied — paste it into a message`);
  };

  /** PQ-6: who owes you in the open group. */
  const { owers, youOwe } = owersInGroup({
    transfers: selectedGroup && !isPersonalView ? (groupBalances?.transfers ?? []) : [],
    me: actorUserId,
    nameOf: (id) => memberNames.get(id) ?? "Someone",
    overall: (id) => friends.find((f) => f.userId === id)?.netBalances ?? null,
  });
  const remindOne = async (o: Ower): Promise<RemindResult> => {
    const [first, ...rest] = o.owes;
    const remind = {
      toUserId: o.userId,
      groupId: remindGroupId,
      amountCents: first!.amountCents,
      currency: first!.currency,
      // One reminder an hour, so the other currencies go in the same one.
      ...(rest.length ? { note: `Also ${rest.map((m) => formatCents(m.amountCents, m.currency)).join(" and ")}` } : {}),
    };
    try {
      const r = await once("remind", remind, (idempotencyKey) => client.splits.sendReminder(orgId, remind, { idempotencyKey }));
      return r.sent ? "sent" : "off";
    } catch (err) {
      return /last hour/i.test(errText(err, "")) ? "already" : "failed";
    }
  };

  /** PQ-3: on a person's page, what you asked them to pay or told them you sent. */
  const friendRequests = selectedFriend ? (requestsQuery.data ?? []).filter((r) => r.personUserId === selectedFriend.userId) : [];
  const refreshRequests = () => queryClient.invalidateQueries({ queryKey: ["splitPaymentRequests", orgId] });
  const requestPanels = (name: string) =>
    friendRequests.map((r) => (
      <RequestPanel
        key={r.id}
        request={r}
        name={name}
        onConfirm={async () => {
          try {
            const { settlement } = await client.splits.confirmPaymentRequest(orgId, r.id);
            const owed = selectedFriend?.netBalances.find((b) => b.currency === r.currency)?.amountCents ?? 0;
            const left = settlement ? owed - settlement.amountCents : 0;
            haptic(left > 0 ? "partial" : "success");
            showToast(
              !settlement
                ? "This was already settled, so nothing was added"
                : left > 0
                  ? `${formatCents(left, r.currency)} still to come from ${shortName(name)}`
                  : `All square with ${shortName(name)}`,
            );
            await invalidateAll();
          } catch (err) {
            showError(errText(err, "Could not record that. Try again."));
          }
        }}
        onNotYet={async () => {
          try {
            await client.splits.paymentNotArrived(orgId, r.id);
            showToast(`${shortName(name)} will see that it hasn’t come yet`);
            await refreshRequests();
          } catch (err) {
            showError(errText(err, "Could not send that. Try again."));
          }
        }}
        onCancel={async () => {
          const ok = await confirmDialog({
            title: "Stop this link?",
            body: `${shortName(name)} won’t be able to open it any more. Your balance stays as it is.`,
            action: "Stop the link",
          });
          if (!ok) return;
          try {
            await client.splits.cancelPaymentRequest(orgId, r.id);
            await refreshRequests();
          } catch (err) {
            showError(errText(err, "Could not stop the link. Try again."));
          }
        }}
      />
    ));

  shortcutRef.current = (e: KeyboardEvent) => {
    if (isPhone || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    const modalOpen =
      addExpenseOpen || !!settlePrefill || createGroupOpen || searchOpen || !!settingsGroup || !!settleChoices;
    if (e.key === "Escape" && shortcutsOpen) return setShortcutsOpen(false);
    if (modalOpen) return;
    if (gPending.current) {
      gPending.current = false;
      const dest = ({ d: "dashboard", a: "activity", e: "all", r: "recurring" } as const)[e.key as "d" | "a" | "e" | "r"];
      if (dest) {
        e.preventDefault();
        goTab(dest);
      }
      return;
    }
    switch (e.key) {
      case "a":
        e.preventDefault();
        setAddExpenseOpen(true);
        break;
      case "s":
        e.preventDefault();
        handleSettleUpClick();
        break;
      case "/":
        e.preventDefault();
        setSearchQ("");
        setSearchOpen(true);
        break;
      case "?":
        setShortcutsOpen((v) => !v);
        break;
      case "g":
        gPending.current = true;
        setTimeout(() => (gPending.current = false), 1000);
        break;
    }
  };

  const refreshAll = async () => {
    setRefreshing(true);
    try {
      await invalidateAll();
    } finally {
      setRefreshing(false);
      setPull(0);
    }
  };

  const owedFriends = friends.filter((f) => (f.netBalances[0]?.amountCents ?? 0) > 0);
  const oweFriends = friends.filter((f) => (f.netBalances[0]?.amountCents ?? 0) < 0);

  const title =
    activeTab === "groups"
      ? "Groups"
      : activeTab === "friends"
        ? "Home"
        : activeTab === "account"
          ? "Account"
          : activeTab === "dashboard"
      ? "Dashboard"
      : activeTab === "activity"
        ? "Activity"
        : activeTab === "all"
          ? "All expenses"
          : activeTab === "recurring"
            ? "Recurring expenses"
            : activeTab === "group"
              ? (selectedGroup?.name ?? "Group")
              : (selectedFriend?.displayName ?? "Friend");

  const showExpenseFeed = activeTab === "all" || activeTab === "group" || activeTab === "friend";

  const personPhotos = new Map<string, string>();
  for (const g of groups) for (const m of g.members) if (m.avatarUrl) personPhotos.set(m.userId, m.avatarUrl);
  for (const m of groupBalances?.members ?? []) if (m.avatarUrl) personPhotos.set(m.userId, m.avatarUrl);
  for (const f of friends) if (f.avatarUrl) personPhotos.set(f.userId, f.avatarUrl);
  if (myAvatarUrl) personPhotos.set(actorUserId, myAvatarUrl);
  // OL-16: real names for people's initials, where a row says "You" or a short name.
  const personNames = new Map<string, string>();
  for (const f of friends) personNames.set(f.userId, f.displayName);
  for (const g of groups) for (const m of g.members) personNames.set(m.userId, m.displayName);
  personNames.set(actorUserId, actorName);
  const myNames = new Set([actorName, ...groups.flatMap((g) => g.members.filter((m) => m.userId === actorUserId).map((m) => m.displayName))]);

  return (
    <PersonPhotosContext.Provider value={personPhotos}>
    <PersonNamesContext.Provider value={personNames}>
    <OpenTargetsContext.Provider value={openTargets}>
    <div
      ref={rootRef}
      className="sw-root fixed inset-0 z-40 flex flex-col overflow-hidden bg-[var(--sw-bg)] text-[var(--sw-fg)]"
      data-theme={theme === "system" ? undefined : theme}
      style={{
        fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", system-ui, Roboto, "Helvetica Neue", Arial, sans-serif',
      }}
    >
      <style>{SW_GLOBAL_CSS + QUICK_LOOK_CSS}</style>
      {(slideAside.showing || slideAside.open) && (
        <QuickLook
          open={slideAside.open}
          me={actorUserId}
          expenses={everyExpense ?? []}
          currency={resolveDefaultCurrency(defaultCurrency)}
          personal={storedFlag("opensplit.curveIncludesPersonal", true)}
          personalGroupId={personalGroup?.id ?? null}
          loadedFrom={null}
          onFull={(category) => openFullInsights({ range: "1M", ...(category ? { category } : {}) })}
          onExpense={(e) => {
            slideAside.close();
            openSaved(e);
          }}
          onClose={slideAside.close}
        />
      )}
      <MotionConfig reducedMotion="user">
      <Splash ready={!!balancesQuery.data || !!balancesQuery.error} />
      <StatusBarFill color={barColor} />
      <OfflineBanner />
      {phoneGate === "needed" && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="phone-gate-title"
          className="fixed inset-0 z-[80] overflow-y-auto bg-[var(--sw-bg)]"
        >
          <AuthCard>
            <PhoneSettings
              gate
              client={client}
              orgId={orgId}
              onToast={showToast}
              confirm={askConfirm}
              onChange={(p) => p && setPhoneGate("ok")}
            />
            <button
              type="button"
              disabled={signingOut}
              onClick={() => void signOut()}
              className="mt-5 h-11 w-full text-[15px] text-[var(--sw-muted)]"
            >
              {signingOut ? "Signing out…" : "Sign out"}
            </button>
          </AuthCard>
        </div>
      )}

      {/* ── Splitwise header bar ─────────────────────────────────── */}
      <header className="sw-home-card shrink-0 border-b border-[var(--sw-line)] bg-[var(--sw-bg-2)] pt-safe max-md:hidden text-[var(--sw-fg)] shadow-[0_1px_2px_rgba(0,0,0,0.15)]">
        <div className="mx-auto flex h-[50px] max-w-[1110px] items-center justify-between px-4">
          <button
            type="button"
            onClick={() => goTab("dashboard")}
            className="flex items-center gap-2 text-[20px] font-bold tracking-tight"
          >
            <BrandMark size={28} />
            SplitEco
          </button>
          <div className="relative flex items-center gap-1">
          {activeTab === "dashboard" && (everyExpense?.length ?? 0) > 0 && (
            <button type="button" onClick={slideAside.show} aria-label="Quick look at Insights" title="Quick look at Insights" className="rounded-xl p-1.5 hover:bg-[var(--sw-bg-3)]">
              <BarChart3 className="h-5 w-5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setSearchOpen(true);
              setSearchQ("");
            }}
            aria-label="Search"
            className="rounded-xl p-1.5 hover:bg-[var(--sw-bg-3)]"
          >
            <Search className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            className="flex items-center gap-2 rounded-md px-1.5 py-1 text-[15px] font-bold hover:bg-[var(--sw-bg-3)]"
          >
            <MyAvatar url={myAvatarUrl} seed={actorUserId} name={actorName} size={26} />
            <span className="hidden sm:inline">{actorName}</span>
            <ChevronDown className="h-4 w-4" />
          </button>
          <AnimatePresence>
            {menuOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)} />
                <motion.ul
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.12 }}
                  className="absolute right-0 top-[calc(100%+6px)] z-50 w-[200px] rounded-2xl border border-black/20 bg-[var(--sw-bg)] py-1 text-[15px] font-normal text-[var(--sw-fg)] shadow-[0_5px_10px_rgba(0,0,0,0.2)] before:absolute before:-top-[7px] before:right-4 before:border-x-[7px] before:border-b-[7px] before:border-x-transparent before:border-b-[var(--sw-bg)]"
                >
                  {(
                    [
                      ["Your account", () => goTab("account")],
                      ["Create a group", () => setCreateGroupOpen(true)],
                      ["Join a group", () => openJoin()],
                      ["Import a group (CSV)", () => setImportOpen(true)],
                      ["Export as CSV", () => handleExportCsv(selectedGroupId ?? undefined)],
                      ...(selectedGroupId
                        ? ([["Export group (CSV)", () => handleExportCsv(selectedGroupId, "splitwise")]] as const)
                        : []),
                      ["Back to console", () => leavePage(`/orgs/${orgSlug}`)],
                    ] as const
                  ).map(([label, fn]) => (
                    <li key={label}>
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          fn();
                        }}
                        className="block w-full px-4 py-1 text-left hover:bg-[var(--sw-main)] hover:text-[var(--sw-on-main)]"
                      >
                        {label}
                      </button>
                    </li>
                  ))}
                </motion.ul>
              </>
            )}
          </AnimatePresence>
          </div>
        </div>
      </header>

      {/* ── Phone header (Splitwise app: round 🔍, title, pill action) ─── */}
      {activeTab !== "group" && activeTab !== "friend" && (
        <header className={cn("sw-home-card flex shrink-0 items-center justify-between gap-3 bg-[var(--sw-bg)] px-4 pb-3 pt-[max(12px,calc(env(safe-area-inset-top)_+_4px))] text-[var(--sw-fg)] md:hidden", activeTab !== "friends" && "border-b border-[var(--sw-line)]")}>
          {activeTab === "all" || activeTab === "recurring" ? (
            <div className="flex min-w-0 items-center gap-3">
              <button type="button" aria-label="Back" onClick={() => goTab("account")} className={ROUND_BTN}>
                <BackIcon />
              </button>
              <span className="truncate text-[20px] font-bold">{title}</span>
            </div>
          ) : activeTab === "friends" ? (
            // OL-5: the bar below already says this is Home, so the top carries the app's own name instead.
            <span className="flex min-w-0 items-center gap-2.5">
              <BrandMark size={30} />
              <span className="truncate text-[20px] font-bold">SplitEco</span>
            </span>
          ) : (
            <span className="truncate text-[20px] font-bold">{title}</span>
          )}
          <div className="flex shrink-0 items-center gap-2">
            {(activeTab === "groups" || activeTab === "dashboard") && (
              <button type="button" onClick={() => setCreateGroupOpen(true)} className={PILL_BTN}>
                Create group
              </button>
            )}
            {activeTab !== "all" && activeTab !== "recurring" && (
              <div className="sw-actions flex items-center gap-2">
              {/* OL-5: Insights is a button at the top of Home, beside the bell, not a row in the list. */}
              {activeTab === "friends" && (everyExpense?.length ?? 0) > 0 && (
                <>
                {/* The pull that slides Home aside, for a keyboard or a screen reader. */}
                <button type="button" onClick={slideAside.show} className="sr-only focus:not-sr-only focus:rounded-full focus:px-3 focus:text-[13px]">
                  Quick look at Insights
                </button>
                <button type="button" aria-label="Insights" onClick={() => openFullInsights()} className={ROUND_BTN}>
                  <BarChart3 className="h-6 w-6" />
                </button>
                </>
              )}
              <NotificationBell unread={unreadCount} onClick={() => setNotifOpen(true)} className={ROUND_BTN} />
              {activeTab !== "account" && (
                <button
                  type="button"
                  aria-label="Search"
                  onClick={() => {
                    setSearchOpen(true);
                    setSearchQ("");
                  }}
                  className={ROUND_BTN}
                >
                  <Search className="h-6 w-6" />
                </button>
              )}
              </div>
            )}
          </div>
        </header>
      )}

      {/* Search overlay */}
      <AnimatePresence>
        {searchOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="fixed inset-0 z-[65] flex flex-col bg-[var(--sw-bg)]"
          >
            <SearchBar value={searchQ} onChange={setSearchQ} onClose={() => setSearchOpen(false)} placeholder="Search groups, friends, expenses" />
            <div className="mx-auto w-full max-w-[700px] flex-1 overflow-y-auto border-t border-[var(--sw-line)]">
              {(() => {
                const q = searchQ.trim().toLowerCase();
                if (!q)
                  return <p className="px-4 py-10 text-center text-[15px] text-[var(--sw-muted)]">Type to search your groups, friends and expenses.</p>;
                const gs = groups.filter((g) => g.name.toLowerCase().includes(q));
                const fs = friends.filter((f) => f.displayName.toLowerCase().includes(q) || (f.email ?? "").toLowerCase().includes(q));
                const es = (everyExpense ?? allExpenses).filter((e) => e.description.toLowerCase().includes(q) || (e.notes ?? "").toLowerCase().includes(q));
                if (!gs.length && !fs.length && !es.length)
                  return <p className="px-4 py-10 text-center text-[15px] text-[var(--sw-muted)]">No results for &ldquo;{searchQ}&rdquo;</p>;
                const head = (t: string) => <p className="px-4 pb-1 pt-4 text-[13px] font-bold uppercase tracking-wide text-[var(--sw-muted)]">{t}</p>;
                const close = () => setSearchOpen(false);
                return (
                  <>
                    {gs.length > 0 && head("Groups")}
                    {gs.map((g) => (
                      <button key={g.id} type="button" onClick={() => { goGroup(g.id); close(); }} className="flex w-full items-center gap-3 border-b border-[var(--sw-line)] px-4 py-2.5 text-left hover:bg-[var(--sw-bg-2)]">
                        <GroupAvatar type={g.type} seed={g.id} size={36} />
                        <span className="text-[17px] font-bold">{g.name}</span>
                      </button>
                    ))}
                    {fs.length > 0 && head("Friends")}
                    {fs.map((f) => (
                      <button key={f.userId} type="button" onClick={() => { goFriend(f.userId); close(); }} className="flex w-full items-center gap-3 border-b border-[var(--sw-line)] px-4 py-2.5 text-left hover:bg-[var(--sw-bg-2)]">
                        <Avatar name={f.displayName} seed={f.userId} size={36} />
                        <span className="text-[17px] font-bold">{f.displayName}</span>
                      </button>
                    ))}
                    {es.length > 0 && head("Expenses")}
                    {es.map((e) => (
                      <button
                        key={e.id}
                        type="button"
                        onClick={() => {
                          if (e.groupId) goGroup(e.groupId);
                          else goTab("all");
                          setDetailExpense(e);
                          close();
                        }}
                        className="flex w-full items-center gap-3 border-b border-[var(--sw-line)] px-4 py-2.5 text-left hover:bg-[var(--sw-bg-2)]"
                      >
                        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--sw-bg-3)] text-[20px]">
                          {(CATEGORY_META[e.category] ?? CATEGORY_META.general).emoji}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[17px] font-bold">{e.description}</span>
                          <span className="text-[13px] text-[var(--sw-muted)]">
                            {e.expenseDate}
                            {e.groupId ? ` · ${groups.find((g) => g.id === e.groupId)?.name ?? ""}` : ""}
                          </span>
                        </span>
                        <span className="text-[15px] font-bold">{formatCents(e.amountCents, e.currency)}</span>
                      </button>
                    ))}
                  </>
                );
              })()}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {!online && (
        <div role="status" className="shrink-0 border-b border-[var(--sw-note-bg)] bg-[var(--sw-note-bg)] px-4 py-1.5 text-center text-[13px] text-[var(--sw-note-fg)]">
          You&rsquo;re offline — showing balances from{" "}
          {lastSync ? lastSync.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) : "earlier"}. Changes
          will fail until you reconnect.
        </div>
      )}

      {/* A message: a pill over the top of whatever is open, clear of the bars and the keyboard. */}
      <div className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top)+10px)] z-[95] flex justify-center px-4">
        <AnimatePresence>
          {toast && (
            <motion.div
              key={toast.text}
              role={toast.tone === "error" ? "alert" : "status"}
              initial={{ y: -24, opacity: 0, scale: 0.96 }}
              animate={{ y: 0, opacity: 1, scale: 1 }}
              exit={{ y: -16, opacity: 0, scale: 0.98 }}
              transition={{ duration: 0.22, ease: [0.2, 0.8, 0.2, 1] }}
              className="pointer-events-auto flex min-h-12 max-w-[460px] items-center gap-3 rounded-[24px] border border-[var(--sw-line)] bg-[var(--sw-bg-2)] py-2 pl-3 pr-2 text-[15px] leading-5 text-[var(--sw-fg)] shadow-[0_8px_32px_rgba(0,0,0,0.22)]"
            >
              <span
                className={cn(
                  "flex h-7 w-7 shrink-0 items-center justify-center rounded-full",
                  toast.tone === "error" ? "bg-[var(--sw-err-bg)] text-[var(--sw-err-fg)]" : "bg-[var(--sw-ok-bg)] text-[var(--sw-ok-fg)]",
                )}
              >
                {toast.tone === "error" ? <AlertTriangle className="h-4 w-4" /> : <Check className="h-4 w-4" />}
              </span>
              <span className="min-w-0 flex-1">{toast.text}</span>
              {(toast.undoPaymentId || toast.undoExpenseId) && (
                <button
                  type="button"
                  onClick={() =>
                    toast.undoPaymentId ? handleRestorePayment(toast.undoPaymentId) : handleRestoreExpense(toast.undoExpenseId!)
                  }
                  className="min-h-9 shrink-0 rounded-full bg-[var(--sw-bg-3)] px-3 font-bold"
                >
                  Undo
                </button>
              )}
              <button type="button" onClick={() => setToast(null)} aria-label="Dismiss" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--sw-muted)]">
                <X className="h-4 w-4" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <div
        ref={scrollerRef}
        className={cn(
          "sw-home-card sw-home-foot flex-1 overflow-y-auto overscroll-y-contain",
          // MB-10: the native bar's floating Add button sits above the bar, so the list ends higher.
          nativeTabs ? "max-md:pb-[calc(env(safe-area-inset-bottom)+170px)]" : "max-md:pb-[calc(env(safe-area-inset-bottom)+156px)]",
        )}
        onTouchStart={(e) => {
          pullStart.current = isPhone && e.currentTarget.scrollTop <= 0 ? e.touches[0]!.clientY : null;
        }}
        onTouchMove={(e) => {
          if (pullStart.current === null || refreshing) return;
          const d = e.touches[0]!.clientY - pullStart.current;
          setPull(d > 0 ? Math.min(90, d * 0.5) : 0);
        }}
        onTouchEnd={() => {
          if (pullStart.current === null) return;
          pullStart.current = null;
          if (pull >= 60) void refreshAll();
          else setPull(0);
        }}
      >
        {(pull > 0 || refreshing) && (
          <div
            className="flex items-end justify-center overflow-hidden text-[13px] text-[var(--sw-muted)] md:hidden"
            style={{ height: refreshing ? 40 : pull }}
            aria-live="polite"
          >
            <span className="pb-2">{refreshing ? "Refreshing…" : pull >= 60 ? "Release to refresh" : "Pull to refresh"}</span>
          </div>
        )}
        <div className="mx-auto flex max-w-[1110px] items-start">
          {/* ── Left navigation ─────────────────────────────────── */}
          <nav className="sticky top-0 hidden w-[200px] shrink-0 pt-4 pr-3 text-[15px] md:block">
            <SideLink active={activeTab === "dashboard"} onClick={() => goTab("dashboard")}>
              <LayoutGrid className="h-4 w-4 text-[var(--sw-fg)]" /> Dashboard
            </SideLink>
            <SideLink active={activeTab === "activity"} onClick={() => goTab("activity")}>
              <Flag className="h-4 w-4 text-[var(--sw-fg)]" /> Recent activity
            </SideLink>
            <SideLink active={activeTab === "all"} onClick={() => goTab("all")}>
              <List className="h-4 w-4 text-[var(--sw-muted)]" /> All expenses
            </SideLink>
            <SideLink active={activeTab === "recurring"} onClick={() => goTab("recurring")}>
              <Repeat className="h-4 w-4 text-[var(--sw-muted)]" /> Recurring
            </SideLink>

            <SideLink active={activeTab === "group" && !!personalGroup && selectedGroupId === personalGroup.id} onClick={() => void openPersonal()}>
              <UserIcon className="h-4 w-4 text-[var(--sw-muted)]" /> Personal
            </SideLink>

            <SideHeader label="Groups" onAdd={() => setCreateGroupOpen(true)} />
            {sharedGroups.length === 0 ? (
              <p className="px-2 py-1 text-[13px] text-[var(--sw-muted)]">You do not have any groups yet.</p>
            ) : (
              sharedGroups.map((g) => (
                <SideLink
                  key={g.id}
                  small
                  active={activeTab === "group" && selectedGroupId === g.id}
                  onClick={() => goGroup(g.id)}
                >
                  <Tag className="h-3.5 w-3.5 text-[var(--sw-muted)]" />
                  <span className="truncate">{g.name}</span>
                </SideLink>
              ))
            )}

            <SideHeader label="Friends" onAdd={() => openJoin()} />
            {friends.length === 0 ? (
              <p className="px-2 py-1 text-[13px] text-[var(--sw-muted)]">You have not added any friends yet.</p>
            ) : (
              friends.map((f) => (
                <SideLink
                  key={f.userId}
                  small
                  active={activeTab === "friend" && selectedFriendId === f.userId}
                  onClick={() => goFriend(f.userId)}
                >
                  <UserIcon className="h-3.5 w-3.5 text-[var(--sw-muted)]" />
                  <span className="truncate">{f.displayName}</span>
                </SideLink>
              ))
            )}

            {/* Invite box */}
            <div className="mt-5 overflow-hidden rounded-2xl border border-[var(--sw-line)]">
              <div className="bg-[var(--sw-bg-2)] px-2.5 py-1.5 text-[13px] font-bold text-[var(--sw-fg)]">
                Join a group
              </div>
              <form onSubmit={handleJoinInvite} className="space-y-2 p-2.5">
                <input
                  type="text"
                  value={inviteCodeInput}
                  onChange={(e) => setInviteCodeInput(e.target.value)}
                  placeholder="Invite code or link"
                  className="w-full rounded-xl border border-[var(--sw-line-strong)] bg-[var(--sw-bg)] px-2 py-1 text-[13px] outline-none focus:border-[var(--sw-accent)]"
                />
                <button type="submit" className={cn(SW_BTN, SW_BTN_GREY, "w-full text-[13px]")}>
                  Join
                </button>
              </form>
            </div>
          </nav>

          {/* ── Center column ───────────────────────────────────── */}
          <motion.main
            key={activeTab === "group" ? `g-${selectedGroupId}` : activeTab === "friend" ? `f-${selectedFriendId}` : activeTab}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.16, ease: "easeOut" }}
            className="min-w-0 flex-1 md:min-h-[calc(100dvh-50px)] md:border-x md:border-[var(--sw-line)] md:shadow-[0_0_12px_rgba(0,0,0,0.12)]"
          >
            {/* ── Phone group header (Splitwise app) ─────────────── */}
            {/* Slim top bar, pinned so the group name never scrolls away. */}
            {activeTab === "group" && selectedGroup && (
              <div className="sticky top-0 z-20 flex md:hidden items-center gap-3 border-b border-[var(--sw-line)] bg-[var(--sw-bg)] px-4 pb-2 pt-[max(10px,calc(env(safe-area-inset-top)_+_4px))]">
                {!isPersonalView && (
                  <button type="button" aria-label="Back" onClick={() => goTab("groups")} className={ROUND_BTN}>
                    <BackIcon />
                  </button>
                )}
                <GroupAvatar type={selectedGroup.type} seed={selectedGroup.id} size={36} rounded={10} />
                <h1 className="min-w-0 flex-1 truncate text-[20px] font-bold leading-tight">{selectedGroup.name}</h1>
                <button type="button" aria-label="Group settings" onClick={() => setSettingsGroup(selectedGroup)} className={ROUND_BTN}>
                  <Settings className="h-6 w-6" />
                </button>
              </div>
            )}
            {activeTab === "group" && selectedGroup && (
              <div className="md:hidden">
                <div className="px-4 pt-5">
                  {(() => {
                    const mine = (groupBalances?.transfers ?? []).filter(
                      (t) => t.fromUserId === actorUserId || t.toUserId === actorUserId,
                    );
                    const overall = balances?.groups.find((g) => g.groupId === selectedGroup.id)?.actorBalances.filter((b) => b.amountCents !== 0) ?? [];
                    if (overall.length === 0)
                      return <p className="text-[17px]">You are all settled up in this group.</p>;
                    return (
                      <>
                        <button
                          type="button"
                          onClick={() => setOweOpen((v) => !v)}
                          aria-expanded={oweOpen}
                          className="flex w-full items-center justify-between text-left text-[17px]"
                        >
                          <span>
                            {overall.map((b) => (
                              <span key={b.currency} className="block">
                                {b.amountCents < 0 ? "You owe " : "You are owed "}
                                <span className={b.amountCents < 0 ? "text-[var(--sw-neg)]" : "text-[var(--sw-pos)]"}>
                                  {formatCents(Math.abs(b.amountCents), b.currency)}
                                </span>{" "}
                                overall
                              </span>
                            ))}
                          </span>
                          <ChevronDown className={cn("h-6 w-6 transition-transform", oweOpen && "rotate-180")} />
                        </button>
                        <AnimatePresence initial={false}>
                          {oweOpen && mine.length > 0 && (
                            <motion.ul
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: "auto", opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              className="mt-3 space-y-2 overflow-hidden border-l-2 border-[var(--sw-line-strong)] pl-4 text-[17px] text-[var(--sw-fg-2)]"
                            >
                              {mine.map((t, i) => (
                                <li key={i} className="flex items-center gap-2">
                                  {t.fromUserId === actorUserId ? (
                                    <span>
                                      You owe {shortName(memberNames.get(t.toUserId) ?? "someone")}{" "}
                                      <span className="text-[var(--sw-neg)]">{formatCents(t.amountCents, t.currency)}</span>
                                    </span>
                                  ) : (
                                    <span>
                                      {shortName(memberNames.get(t.fromUserId) ?? "Someone")} owes you{" "}
                                      <span className="text-[var(--sw-pos)]">{formatCents(t.amountCents, t.currency)}</span>
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    aria-label="Why this amount?"
                                    onClick={() => openWhy(t)}
                                    className="rounded-full text-[var(--sw-muted)]"
                                  >
                                    <HelpCircle className="h-5 w-5" />
                                  </button>
                                </li>
                              ))}
                            </motion.ul>
                          )}
                        </AnimatePresence>
                      </>
                    );
                  })()}
                  {settleBy[selectedGroup.id] && !isPersonalView && (
                    <button
                      type="button"
                      onClick={() => setSettingsGroup(selectedGroup)}
                      className="mt-2 flex items-center gap-1.5 text-[15px] text-[var(--sw-muted)]"
                    >
                      <Calendar className="h-4 w-4" />
                      Settle up by{" "}
                      {new Date(`${settleBy[selectedGroup.id]}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                    </button>
                  )}
                  <div className="-mx-4 mt-5 flex gap-2 overflow-x-auto px-4 pb-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                    {!isPersonalView && (
                      <button
                      type="button"
                      onClick={handleSettleUpClick}
                      className="shrink-0 rounded-full border border-[var(--sw-accent)] px-4 py-1.5 text-[15px] font-bold text-[var(--sw-accent)]"
                    >
                      Settle up
                    </button>
                    )}
                    {owers.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setRemindGroupId(selectedGroup.id)}
                        className="shrink-0 rounded-full border border-[var(--sw-line-strong)] px-4 py-1.5 text-[15px] font-bold"
                      >
                        Remind everyone
                      </button>
                    )}
                    <FilterChip count={feedFilterCount(feedFilter)} onClick={() => setFilterOpen(true)} />
                    {/* OL-5: shown when there is an open split to find (or the filter is on, so it can be turned off). */}
                    {!isPersonalView && (openSplitCount > 0 || openSplitsOnly) && (
                      <button
                        type="button"
                        onClick={() => setOpenSplitsOnly((v) => !v)}
                        className={cn(
                          "inline-flex shrink-0 items-center gap-2 rounded-full border px-4 py-1.5 text-[15px] font-bold transition",
                          openSplitsOnly
                            ? "border-[var(--sw-accent)] bg-[var(--sw-tint)] text-[var(--sw-fg)]"
                            : "border-[var(--sw-line-strong)] bg-[var(--sw-bg)] text-[var(--sw-fg)]",
                        )}
                      >
                        <span
                          className={cn(
                            "inline-flex h-2 w-2 rounded-full bg-[var(--sw-mark)]",
                            openSplitCount > 0 && "sw-calm-dot",
                          )}
                        />
                        Open split{openSplitCount > 0 ? ` (${openSplitCount})` : ""}
                      </button>
                    )}
                    {/* OL-5: shown when the group has an event. A first event is made from the group's settings or while adding an expense. */}
                    {(eventsQuery.data?.length ?? 0) > 0 && (
                      <button
                        type="button"
                        onClick={() => setEventsOpen(true)}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[var(--sw-line-strong)] px-4 py-1.5 text-[15px] font-bold"
                      >
                        <PartyPopper className="h-5 w-5" /> Events
                        <span className="font-normal text-[var(--sw-muted)]">· {eventsQuery.data!.length}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setGroupPanel("people")}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[var(--sw-line-strong)] px-4 py-1.5 text-[15px] font-bold"
                    >
                      <Users className="h-5 w-5" /> {selectedGroup.members.length}
                    </button>
                    {(
                      [
                        ["balances", "Balances"],
                        ["insights", "Insights"],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setGroupPanel(id)}
                        className="shrink-0 rounded-full border border-[var(--sw-line-strong)] px-4 py-1.5 text-[15px] font-bold"
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* ── Phone friend header: slim bar pinned so the name never scrolls away ─── */}
            {activeTab === "friend" && selectedFriend && (
              <div className="sticky top-0 z-20 flex items-center gap-3 border-b border-[var(--sw-line)] bg-[var(--sw-bg)] px-4 pb-2 pt-[max(10px,calc(env(safe-area-inset-top)_+_4px))] md:hidden">
                <button type="button" aria-label="Back" onClick={() => goTab("friends")} className={ROUND_BTN}>
                  <BackIcon />
                </button>
                <Avatar name={selectedFriend.displayName} seed={selectedFriend.userId} size={36} />
                <h1 className="min-w-0 flex-1 truncate text-[20px] font-bold leading-tight">{selectedFriend.displayName}</h1>
                <button type="button" aria-label="Friend settings" onClick={() => setSettingsFriendId(selectedFriend.userId)} className={ROUND_BTN}>
                  <Settings className="h-6 w-6" />
                </button>
              </div>
            )}
            {activeTab === "friend" && selectedFriend && (
              <div className="md:hidden">
                <div className="px-4 pt-5">
                  {(() => {
                    const open = selectedFriend.netBalances.filter((b) => b.amountCents !== 0);
                    if (open.length === 0) return <p className="text-[17px]">You are all settled up.</p>;
                    const lines = friendLines;
                    return (
                      <>
                        <button
                          type="button"
                          onClick={() => setOweOpen((v) => !v)}
                          aria-expanded={oweOpen}
                          className="flex w-full items-center justify-between text-left text-[17px]"
                        >
                          <span>
                            {open.map((b) => (
                              <span key={b.currency} className="block">
                                {b.amountCents > 0 ? `${shortName(selectedFriend.displayName)} owes you ` : `You owe ${shortName(selectedFriend.displayName)} `}
                                <span className={b.amountCents > 0 ? "text-[var(--sw-pos)]" : "text-[var(--sw-neg)]"}>
                                  {formatCents(Math.abs(b.amountCents), b.currency)}
                                </span>{" "}
                                overall
                              </span>
                            ))}
                          </span>
                          {lines.length > 0 && <ChevronDown className={cn("h-6 w-6 transition-transform", oweOpen && "rotate-180")} />}
                        </button>
                        <AnimatePresence initial={false}>
                          {oweOpen && lines.length > 0 && (
                            <motion.ul
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: "auto", opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              className="mt-3 space-y-2 overflow-hidden border-l-2 border-[var(--sw-line-strong)] pl-4 text-[17px] text-[var(--sw-fg-2)]"
                            >
                              {lines.map((l, i) => (
                                <PairLineItem key={i} line={l} name={shortName(selectedFriend.displayName)} />
                              ))}
                            </motion.ul>
                          )}
                        </AnimatePresence>
                      </>
                    );
                  })()}
                  <div className="-mx-4 mt-5 flex gap-2 overflow-x-auto px-4 pb-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                    {!isPersonalView && (
                      <button
                      type="button"
                      onClick={handleSettleUpClick}
                      className="shrink-0 rounded-full border border-[var(--sw-accent)] px-4 py-1.5 text-[15px] font-bold text-[var(--sw-accent)]"
                    >
                      Settle up
                    </button>
                    )}
                    <FilterChip count={feedFilterCount(feedFilter)} onClick={() => setFilterOpen(true)} />
                    {selectedFriend.netBalances
                      .filter((b) => (selectedFriend.userId.startsWith("frn_") ? b.amountCents !== 0 : b.amountCents > 0))
                      .slice(0, 1)
                      .map((b) => (
                        <button
                          key={b.currency}
                          type="button"
                          onClick={() => handleRemind(selectedFriend.displayName, b.amountCents, b.currency, selectedFriend.userId)}
                          className="shrink-0 rounded-full border border-[var(--sw-line-strong)] px-4 py-1.5 text-[15px] font-bold"
                        >
                          {selectedFriend.userId.startsWith("frn_") ? "Share" : "Remind"}
                        </button>
                      ))}
                    <button
                      type="button"
                      onClick={() => handleExportCsv()}
                      className="shrink-0 rounded-full border border-[var(--sw-line-strong)] px-4 py-1.5 text-[15px] font-bold"
                    >
                      Export
                    </button>
                  </div>
                  {friendRequests.length > 0 && <div className="space-y-3 pb-4">{requestPanels(selectedFriend.displayName)}</div>}
                </div>
              </div>
            )}

            {/* Top bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--sw-line)] bg-[var(--sw-bg-3)] px-4 py-3 max-md:hidden">
              <div className="flex min-w-0 items-center gap-3">
                {activeTab === "group" && selectedGroup && (
                  <GroupAvatar type={selectedGroup.type} seed={selectedGroup.id} size={48} rounded={12} playing />
                )}
                {activeTab === "friend" && selectedFriend && (
                  <Avatar name={selectedFriend.displayName} seed={selectedFriend.userId} size={48} />
                )}
                <div className="min-w-0">
                  <h1 className="truncate text-[24px] font-bold leading-tight">{title}</h1>
                  {activeTab === "friend" && selectedFriend && (
                    <button
                      type="button"
                      onClick={() => setSettingsFriendId(selectedFriend.userId)}
                      className="inline-flex items-center gap-1 text-[13px] text-[var(--sw-link)] hover:underline"
                    >
                      <Settings className="h-3.5 w-3.5" /> settings
                    </button>
                  )}
                  {activeTab === "group" && selectedGroup && (
                    <p className="text-[13px] text-[var(--sw-muted)]">
                      {selectedGroup.members.length} people ·{" "}
                      {!isPersonalView && (
                        <button
                        type="button"
                        onClick={() => handleCopyInvite(selectedGroup.inviteCode)}
                        className="text-[var(--sw-link)] hover:underline"
                      >
                        invite people
                      </button>
                      )}{" "}
                      ·{" "}
                      <button
                        type="button"
                        onClick={() => setSettingsGroup(selectedGroup)}
                        className="text-[var(--sw-link)] hover:underline"
                      >
                        settings
                      </button>
                    </p>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAddExpenseOpen(true)}
                  className={cn(SW_BTN, SW_BTN_MAIN, "max-md:hidden")}
                >
                  Add an expense
                </button>
                {activeTab === "group" && selectedGroup && !isPersonalView && (openSplitCount > 0 || openSplitsOnly) && (
                  <button
                    type="button"
                    onClick={() => setOpenSplitsOnly((v) => !v)}
                    className={cn(
                      SW_BTN,
                      openSplitsOnly ? "border-[var(--sw-accent)] bg-[var(--sw-tint)] text-[var(--sw-fg)]" : SW_BTN_GREY,
                      "max-md:hidden inline-flex items-center gap-1.5",
                    )}
                  >
                    <span
                      className={cn(
                        "inline-flex h-2 w-2 rounded-full bg-[var(--sw-mark)]",
                        openSplitCount > 0 && "sw-calm-dot",
                      )}
                    />
                    Open split{openSplitCount > 0 ? ` (${openSplitCount})` : ""}
                  </button>
                )}
                {activeTab === "group" && selectedGroup && (eventsQuery.data?.length ?? 0) > 0 && (
                  <button type="button" onClick={() => setEventsOpen(true)} className={cn(SW_BTN, SW_BTN_GREY, "max-md:hidden")}>
                    Events
                  </button>
                )}
                {activeTab === "group" && selectedGroup && owers.length > 0 && (
                  <button type="button" onClick={() => setRemindGroupId(selectedGroup.id)} className={cn(SW_BTN, SW_BTN_GREY, "max-md:hidden")}>
                    Remind everyone
                  </button>
                )}
                {!isPersonalView && (
                  <button type="button" onClick={handleSettleUpClick} className={cn(SW_BTN, SW_BTN_MAIN)}>
                  Settle up
                </button>
                )}
                {(activeTab === "group" || activeTab === "friend") && (
                  <button
                    type="button"
                    onClick={() => setFilterOpen(true)}
                    className={cn(
                      SW_BTN,
                      filterCount > 0 ? "border-[var(--sw-accent)] bg-[var(--sw-tint)] text-[var(--sw-fg)]" : SW_BTN_GREY,
                      "max-md:hidden inline-flex items-center gap-1.5",
                    )}
                  >
                    <SlidersHorizontal className="h-4 w-4" /> Filter{filterCount > 0 ? ` (${filterCount})` : ""}
                  </button>
                )}
              </div>
            </div>

            {/* ── GROUPS TAB (Splitwise app) ─────────────────────── */}
            {(activeTab === "groups" || (isPhone && activeTab === "dashboard")) && (
              <div>
                <OverallLine balances={balances?.overallBalances ?? []} filter={listFilter} onFilter={setListFilter} noun="groups" />
                {groupsQuery.loading ? (
                  <SkeletonRows square />
                ) : sharedGroups.length === 0 ? (
                  <EmptyTab
                    emoji="👥"
                    title="No groups yet"
                    body="Groups make it easy to split apartment bills, trips and more."
                    action="Start a new group"
                    onAction={() => setCreateGroupOpen(true)}
                  />
                ) : (
                  (() => {
                    const withBal = (g: SplitGroup) =>
                      (balances?.groups.find((x) => x.groupId === g.id)?.actorBalances ?? []).filter((b) => b.amountCents !== 0);
                    // Splitwise hides only groups settled up for a while (30 days here).
                    const stale = (g: SplitGroup) => Date.now() - new Date(g.updatedAt).getTime() > 30 * 864e5;
                    const open = sharedGroups.filter((g) => withBal(g).length > 0 || !stale(g));
                    const settled = sharedGroups.filter((g) => withBal(g).length === 0 && stale(g));
                    const byFilter = (g: SplitGroup) => {
                      const b = withBal(g)[0];
                      return listFilter === "all"
                        ? true
                        : listFilter === "outstanding"
                          ? !!b
                          : listFilter === "owe"
                            ? !!b && b.amountCents < 0
                            : !!b && b.amountCents > 0;
                    };
                    const visible = (showSettled || listFilter !== "all" ? sharedGroups : open).filter(byFilter);
                    return (
                      <>
                        {visible.map((g) => {
                          const bals = withBal(g);
                          return (
                            <button
                              key={g.id}
                              type="button"
                              onClick={() => goGroup(g.id)}
                              className="flex w-full items-center gap-3 px-4 py-2 text-left active:bg-[var(--sw-bg-2)] md:hover:bg-[var(--sw-bg-2)]"
                            >
                              <GroupAvatar type={g.type} seed={g.id} size={44} rounded={10} />
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-[17px]">{g.name}</p>
                                {bals.length === 0 ? (
                                  <p className="text-[15px] text-[var(--sw-muted)]">settled up</p>
                                ) : (
                                  bals.map((b) => (
                                    <p key={b.currency} className={cn("text-[15px]", b.amountCents > 0 ? "text-[var(--sw-pos)]" : "text-[var(--sw-neg)]")}>
                                      {b.amountCents > 0 ? "you are owed " : "you owe "}
                                      <strong>{formatCents(Math.abs(b.amountCents), b.currency)}</strong>
                                    </p>
                                  ))
                                )}
                                {(() => {
                                  const lines = (transfersByGroup.get(g.id) ?? []).filter(
                                    (t) => t.fromUserId === actorUserId || t.toUserId === actorUserId,
                                  );
                                  return (
                                    <>
                                      {lines.slice(0, 2).map((t, i) => (
                                        <p key={i} className="truncate text-[13px] text-[var(--sw-muted)]">
                                          {t.toUserId === actorUserId
                                            ? `${memberNames.get(t.fromUserId) ?? "Someone"} owes you `
                                            : `You owe ${memberNames.get(t.toUserId) ?? "someone"} `}
                                          <span className={t.toUserId === actorUserId ? "text-[var(--sw-pos)]" : "text-[var(--sw-neg)]"}>
                                            {formatCents(t.amountCents, t.currency)}
                                          </span>
                                        </p>
                                      ))}
                                      {lines.length > 2 && (
                                        <p className="text-[13px] text-[var(--sw-muted)]">Plus {lines.length - 2} more balance{lines.length - 2 === 1 ? "" : "s"}</p>
                                      )}
                                    </>
                                  );
                                })()}
                              </div>
                            </button>
                          );
                        })}
                        {!showSettled && settled.length > 0 && (
                          <div className="px-4 py-5 text-center">
                            <p className="text-[15px] text-[var(--sw-muted)]">
                              Older settled groups are hidden.
                            </p>
                            <button
                              type="button"
                              onClick={() => setShowSettled(true)}
                              className="mt-2 rounded-full border border-[var(--sw-line-strong)] px-4 py-1.5 text-[15px] font-bold text-[var(--sw-fg)]"
                            >
                              Show {settled.length} settled-up group{settled.length === 1 ? "" : "s"}
                            </button>
                          </div>
                        )}
                        <div className="pb-28" />
                      </>
                    );
                  })()
                )}
              </div>
            )}

            {/* ── FRIENDS TAB (Splitwise app) ────────────────────── */}
            {activeTab === "friends" && (
              <div>
                {!installApp.installed && !installHidden && (
                  <div className="mx-4 mt-3 flex items-center gap-3 rounded-2xl bg-[var(--sw-bg-2)] py-2 pl-3 pr-1.5">
                    <img src="/icons/icon-192.png" alt="" className="h-8 w-8 rounded-[9px]" />
                    <p className="min-w-0 flex-1 text-[15px] leading-tight">
                      <span className="font-bold">Install SplitEco</span>
                      <span className="block text-[13px] text-[var(--sw-muted)]">Opens full screen, like an app</span>
                    </p>
                    <button type="button" onClick={() => void startInstall()} className="rounded-full bg-[var(--sw-main)] px-3 py-1.5 text-[15px] font-bold text-[var(--sw-on-main)]">
                      Install
                    </button>
                    <button
                      type="button"
                      aria-label="Not now"
                      onClick={() => {
                        setInstallHidden(true);
                        try {
                          window.localStorage.setItem("opensplit.installDismissed", "1");
                        } catch {
                          // storage blocked
                        }
                      }}
                      className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--sw-muted)]"
                    >
                      <XIcon className="h-4 w-4" />
                    </button>
                  </div>
                )}
                <HomeInsights
                  personalGroupId={personalGroup?.id ?? null}
                  primaryCurrency={resolveDefaultCurrency(defaultCurrency)}
                  me={actorUserId}
                  balances={balances?.overallBalances ?? []}
                  expenses={everyExpense ?? []}
                  friends={friends}
                  onFriend={(id) => goFriend(id)}
                  onExpense={(e) => {
                    if (e.groupId) goGroup(e.groupId);
                    else goTab("all");
                    setDetailExpense(e);
                  }}
                />
                <OverallLine balances={balances?.overallBalances ?? []} filter={listFilter} onFilter={setListFilter} noun="friends">
                  <p className="text-[13px] font-bold uppercase tracking-wide text-[var(--sw-muted)]">Friends</p>
                </OverallLine>
                {balancesQuery.loading ? (
                  <SkeletonRows />
                ) : friends.length === 0 ? (
                  <EmptyTab
                    emoji="🙋"
                    title="No friends yet"
                    body="Add someone to a group and they show up here with what you owe each other."
                    action="Create a group"
                    onAction={() => setCreateGroupOpen(true)}
                  />
                ) : (
                  <>
                    {friends
                      .filter((f) => {
                        const b = f.netBalances.find((x) => x.amountCents !== 0);
                        return listFilter === "all"
                          ? true
                          : listFilter === "outstanding"
                            ? !!b
                            : listFilter === "owe"
                              ? !!b && b.amountCents < 0
                              : !!b && b.amountCents > 0;
                      })
                      .sort((a, b) => a.displayName.localeCompare(b.displayName))
                      .map((f) => {
                        const b = f.netBalances.find((x) => x.amountCents !== 0);
                        return (
                          <button
                            key={f.userId}
                            type="button"
                            onClick={() => goFriend(f.userId)}
                            className="flex w-full items-center gap-3 px-5 py-2 text-left active:bg-[var(--sw-bg-2)] md:hover:bg-[var(--sw-bg-2)]"
                          >
                            <Avatar name={f.displayName} seed={f.userId} size={40} />
                            <p className="min-w-0 flex-1 truncate text-[17px]">
                              {f.displayName}
                              {f.userId.startsWith("frn_") && <NotJoinedPill />}
                            </p>
                            {!b ? (
                              <span className="text-[13px] text-[var(--sw-muted)]">settled up</span>
                            ) : (
                              <span className={cn("text-right leading-tight", b.amountCents > 0 ? "text-[var(--sw-pos)]" : "text-[var(--sw-neg)]")}>
                                <span className="block text-[13px]">{b.amountCents > 0 ? "owes you" : "you owe"}</span>
                                <span className="text-[17px] font-bold tabular-nums">{formatCents(Math.abs(b.amountCents), b.currency)}</span>
                              </span>
                            )}
                          </button>
                        );
                      })}
                    <div className="h-6" />
                  </>
                )}
              </div>
            )}

            {/* ── ACCOUNT TAB: inset grouped lists, coloured icon tiles ─── */}
            {activeTab === "account" && (
              <div className="mx-auto max-w-[640px] px-4 pb-10">
                <div className="h-4" />
                <button
                  type="button"
                  onClick={() => {
                    setNameDraft(profileQuery.data?.displayName ?? actorName);
                    setAccountPage("profile");
                  }}
                  className="flex w-full items-center gap-4 rounded-2xl bg-[var(--sw-bg-2)] p-4 text-left active:opacity-80"
                >
                  <MyAvatar url={myAvatarUrl} seed={actorUserId} name={actorName} size={60} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[20px] font-bold">{actorName}</p>
                    <p className="truncate text-[15px] text-[var(--sw-muted)]">{profileQuery.data?.email}</p>
                  </div>
                  <ChevronRight className="h-5 w-5 text-[var(--sw-muted)]" />
                </button>
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={async () => {
                      const mine = upiOf(actorUserId);
                      setMyQr(
                        mine
                          ? await QRCode.toDataURL(
                              upiLink({ upiId: mine, name: actorName, amountCents: 0, note: "SplitEco" }).replace("&am=0.00", ""),
                              { margin: 1, width: 260 },
                            )
                          : null,
                      );
                      setAccountPage("code");
                    }}
                    className="flex items-center gap-3 rounded-2xl bg-[var(--sw-bg-2)] p-3 text-left text-[17px] font-bold active:opacity-80"
                  >
                    <IconTile color="#b87400"><QrCode className="h-5 w-5" /></IconTile> Your code
                  </button>
                  <button
                    type="button"
                    onClick={() => setAccountPage("ai")}
                    className="flex items-center gap-3 rounded-2xl bg-[var(--sw-bg-2)] p-3 text-left text-[17px] font-bold active:opacity-80"
                  >
                    <IconTile color="#7c5cff"><Sparkles className="h-5 w-5" /></IconTile> AI connectors
                  </button>
                </div>
                <AccountSection title="Find me">
                  <AccountRow
                    icon={<IconTile color="#25d366"><Phone className="h-5 w-5" /></IconTile>}
                    label="Phone number"
                    onClick={() => setAccountPage("phone")}
                  />
                  <AccountRow
                    icon={<IconTile color="#64748b"><Mail className="h-5 w-5" /></IconTile>}
                    label="Email and Google"
                    detail={profileQuery.data?.email ?? "Not added"}
                    onClick={() => setAccountPage("email")}
                  />
                </AccountSection>
                <AccountSection title="Payments">
                  <AccountRow
                    icon={<IconTile color="#3b82f6"><Wallet className="h-5 w-5" /></IconTile>}
                    label="UPI ID"
                    detail={upiOf(actorUserId) ?? "Not set"}
                    onClick={() => {
                      setUpiDraft(upiOf(actorUserId) ?? "");
                      setUpiError(null);
                      setAccountPage("payments");
                    }}
                  />
                  <AccountRow icon={<IconTile color="#b87400"><Handshake className="h-5 w-5" /></IconTile>} label="Settle all balances" onClick={() => handleSettleUpClick()} />
                </AccountSection>
                <AccountSection title="Your money">
                  <AccountRow icon={<IconTile color="#f59e0b"><Receipt className="h-5 w-5" /></IconTile>} label="All expenses" onClick={() => goTab("all")} />
                  <AccountRow icon={<IconTile color="#6366f1"><Gauge className="h-5 w-5" /></IconTile>} label="Budgets" onClick={() => setAccountPage("budgets")} />
                  <AccountRow icon={<IconTile color="#ec4899"><Repeat className="h-5 w-5" /></IconTile>} label="Recurring expenses" onClick={() => goTab("recurring")} />
                  <AccountRow icon={<IconTile color="#64748b"><Upload className="h-5 w-5" /></IconTile>} label="Export all expenses (CSV)" onClick={() => handleExportCsv()} />
                  <AccountRow
                    icon={<IconTile color="#3b6fb6"><ReceiptText className="h-5 w-5" /></IconTile>}
                    label="Bills"
                    {...(pendingBills ? { detail: `${pendingBills} to split` } : {})}
                    onClick={() => setAccountPage("bills")}
                  />
                  <AccountRow icon={<IconTile color="#0ea5e9"><Download className="h-5 w-5" /></IconTile>} label="Import a group (CSV)" onClick={() => setImportOpen(true)} />
                </AccountSection>
                <AccountSection title="Groups">
                  <AccountRow icon={<IconTile color="#b87400"><Plus className="h-5 w-5" /></IconTile>} label="Create a group" onClick={() => setCreateGroupOpen(true)} />
                  <AccountRow icon={<IconTile color="#a855f7"><KeyRound className="h-5 w-5" /></IconTile>} label="Join a group" onClick={() => openJoin()} />
                  {adminQuery.data === true && (
                    <AccountRow icon={<IconTile color="#0ea5e9"><BarChart3 className="h-5 w-5" /></IconTile>} label="Product analytics" onClick={() => setAnalyticsOpen(true)} />
                  )}
                </AccountSection>
                <AccountSection title="Preferences">
                  <AccountRow
                    icon={<IconTile color="#6366f1"><SunMoon className="h-5 w-5" /></IconTile>}
                    label="Appearance"
                    detail={APP_THEME_LABELS[theme]}
                    onClick={() => setAccountPage("appearance")}
                  />
                  <AccountRow
                    icon={<IconTile color="#e5484d"><Bell className="h-5 w-5" /></IconTile>}
                    label="Notifications"
                    onClick={() => setAccountPage("notifications")}
                  />
                  <AccountRow
                    icon={<IconTile color="#10b981"><Coins className="h-5 w-5" /></IconTile>}
                    label="Default currency"
                    detail={resolveDefaultCurrency(defaultCurrency)}
                    onClick={() => setAccountPage("currency")}
                  />
                </AccountSection>
                <AccountSection title="More">
                  {!installApp.installed && (
                    <AccountRow icon={<IconTile color="#3b6fb6"><Download className="h-5 w-5" /></IconTile>} label="Install app" onClick={() => void startInstall()} />
                  )}
                  <AccountRow icon={<IconTile color="#0ea5e9"><LayoutGrid className="h-5 w-5" /></IconTile>} label="Connected apps" onClick={() => setAccountPage("apps")} />
                  <AccountRow icon={<IconTile color="#64748b"><Info className="h-5 w-5" /></IconTile>} label="About SplitEco" onClick={() => setAccountPage("about")} />
                  <div className="flex items-center gap-3 px-4 py-3 text-[15px] text-[var(--sw-muted)]" aria-live="polite">
                    <span
                      className={cn(
                        "h-2.5 w-2.5 rounded-full",
                        liveStatus === "live" ? "bg-[var(--sw-mark)]" : liveStatus === "connecting" ? "bg-amber-400" : "bg-[var(--sw-line-strong)]",
                      )}
                    />
                    Live updates: {liveStatus === "live" ? "connected" : liveStatus === "connecting" ? "connecting…" : "offline"}
                  </div>
                </AccountSection>
                <button
                  type="button"
                  onClick={async () => {
                    if (
                      await askConfirm(
                        "Log out?",
                        waitingRows.length > 0
                          ? `${waitingRows.length === 1 ? "One split isn't" : `${waitingRows.length} splits aren't`} saved yet. ${waitingRows.length === 1 ? "It" : "They"} will be sent when you sign in to this account again on this browser.`
                          : "You'll need to sign in again to see your groups.",
                        "Log out",
                      )
                    )
                      await signOut();
                  }}
                  disabled={signingOut}
                  className="mt-6 flex w-full items-center justify-center gap-2 rounded-2xl bg-[var(--sw-bg-2)] py-3 text-[17px] font-bold text-[var(--sw-err-fg)] active:opacity-80"
                >
                  <LogOut className="h-5 w-5" /> {signingOut ? "Logging out…" : "Log out"}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (
                      !(await askConfirm(
                        "Delete your account?",
                        "Your profile, devices, notifications, UPI ID and saved bills are removed and you're signed out everywhere. Expenses you share stay in those groups under \"Deleted user\" so balances still add up. This can't be undone.",
                        "Delete account",
                        "DELETE",
                      ))
                    )
                      return;
                    try {
                      await client.splits.forgetAccount(orgId);
                      await client.auth.deleteAccount();
                    } catch (err) {
                      showError(errText(err, "Could not delete your account. Nothing was removed from sign-in; try again."));
                      return;
                    }
                    setToken(null);
                    leavePage("/login");
                  }}
                  className="mx-auto mt-4 block text-[14px] text-[var(--sw-muted)] underline-offset-2 active:underline"
                >
                  Delete account
                </button>
              </div>
            )}

            {/* ── DASHBOARD ─────────────────────────────────────── */}
            {activeTab === "dashboard" && !isPhone && (
              <>
                <div className="grid grid-cols-3 border-b border-[var(--sw-line)] bg-[var(--sw-bg-3)] py-2 text-center">
                  <SummaryCell label="total balance">
                    {!balances || balances.overallBalances.length === 0 ? (
                      <span className="text-[var(--sw-muted)]">$0.00</span>
                    ) : (
                      balances.overallBalances.map((b) => (
                        <span
                          key={b.currency}
                          className={b.amountCents >= 0 ? "text-[var(--sw-pos)]" : "text-[var(--sw-neg)]"}
                        >
                          {b.amountCents >= 0 ? "+ " : "- "}
                          {formatCents(Math.abs(b.amountCents), b.currency)}
                        </span>
                      ))
                    )}
                  </SummaryCell>
                  <SummaryCell label="you owe" bordered>
                    <span className={balances?.youOwe.length ? "text-[var(--sw-neg)]" : "text-[var(--sw-muted)]"}>
                      {balances?.youOwe.length ? formatBalancesList(balances.youOwe) : "$0.00"}
                    </span>
                  </SummaryCell>
                  <SummaryCell label="you are owed">
                    <span className={balances?.youAreOwed.length ? "text-[var(--sw-pos)]" : "text-[var(--sw-muted)]"}>
                      {balances?.youAreOwed.length ? formatBalancesList(balances.youAreOwed) : "$0.00"}
                    </span>
                  </SummaryCell>
                </div>

                {friends.length === 0 && groups.length === 0 ? (
                  <div className="px-8 py-16 text-center">
                    <div className="text-[48px]" aria-hidden>👋</div>
                    <p className="text-[24px] font-bold">Welcome to SplitEco</p>
                    <ol className="mx-auto mt-4 max-w-sm space-y-2 text-left text-[15px] text-[var(--sw-fg-2)]">
                      <li>
                        <strong>1.</strong> Start a group for a trip or your flat — or just add a friend.
                      </li>
                      <li>
                        <strong>2.</strong> Add an expense. It takes about ten seconds.
                      </li>
                      <li>
                        <strong>3.</strong> SplitEco keeps the balances; settle up whenever.
                      </li>
                    </ol>
                    <div className="mt-6 flex justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => setCreateGroupOpen(true)}
                        className={cn(SW_BTN, SW_BTN_MAIN)}
                      >
                        Start a new group
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setImportOpen(true)}
                      className="mt-4 text-[15px] text-[var(--sw-link)] hover:underline"
                    >
                      Have an export from another app? Import it
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-2">
                    <div className="border-r border-[var(--sw-line)]">
                      <h3 className="px-4 pb-2 pt-4 text-[15px] font-bold uppercase text-[var(--sw-muted)]">
                        You owe
                      </h3>
                      {oweFriends.length === 0 ? (
                        <p className="px-4 py-3 text-[15px] text-[var(--sw-muted)]">You do not owe anything</p>
                      ) : (
                        oweFriends.map((f) => (
                          <DashPerson
                            key={f.userId}
                            name={f.displayName}
                            userId={f.userId}
                            line={`you owe ${formatCents(-f.netBalances[0]!.amountCents, f.netBalances[0]!.currency)}`}
                            tone="owe"
                            details={friendGroupLines(f)}
                            onClick={() => goFriend(f.userId)}
                          />
                        ))
                      )}
                    </div>
                    <div>
                      <h3 className="px-4 pb-2 pt-4 text-right text-[15px] font-bold uppercase text-[var(--sw-muted)]">
                        You are owed
                      </h3>
                      {owedFriends.length === 0 ? (
                        <p className="px-4 py-3 text-right text-[15px] text-[var(--sw-muted)]">
                          You are not owed anything
                        </p>
                      ) : (
                        owedFriends.map((f) => (
                          <DashPerson
                            key={f.userId}
                            name={f.displayName}
                            userId={f.userId}
                            line={`owes you ${formatCents(f.netBalances[0]!.amountCents, f.netBalances[0]!.currency)}`}
                            tone="owed"
                            details={friendGroupLines(f)}
                            onClick={() => goFriend(f.userId)}
                          />
                        ))
                      )}
                    </div>
                  </div>
                )}
              </>
            )}

            {/* ── EXPENSE FEED (all / group / friend) ───────────── */}
            {showExpenseFeed && filterCount > 0 && (
              <div className="flex items-center gap-3 border-b border-[var(--sw-line)] px-4 py-2 text-[15px] text-[var(--sw-muted)]">
                <button type="button" onClick={() => setFilterOpen(true)} className="min-w-0 flex-1 truncate text-left">
                  Showing{" "}
                  <span className="text-[var(--sw-fg)]">
                    {[
                      feedFilter.personId
                        ? feedFilter.personId === actorUserId
                          ? "You"
                          : shortName(memberNames.get(feedFilter.personId) ?? "Someone")
                        : null,
                      feedFilter.category ? CATEGORY_META[feedFilter.category].label : null,
                      feedFilter.month ? monthLabel(feedFilter.month) : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </button>
                <button type="button" onClick={() => setFeedFilter(NO_FEED_FILTER)} className="shrink-0 font-bold text-[var(--sw-fg)]">
                  Clear
                </button>
              </div>
            )}
            {showExpenseFeed &&
              (expensesQuery.loading && allExpenses.length === 0 ? (
                <SkeletonRows square />
              ) : monthBuckets.length === 0 && filterCount > 0 ? (
                <div className="px-8 py-16 text-center">
                  <p className="text-[20px] font-bold text-[var(--sw-muted)]">Nothing matches</p>
                  <p className="mt-1 text-[15px] text-[var(--sw-muted)]">No expenses or payments fit these filters.</p>
                  <button type="button" onClick={() => setFeedFilter(NO_FEED_FILTER)} className={cn(SW_BTN, SW_BTN_GREY, "mt-4")}>
                    Clear filters
                  </button>
                </div>
              ) : monthBuckets.length === 0 ? (
                <div className="px-8 py-16 text-center">
                  <p className="text-[20px] font-bold text-[var(--sw-muted)]">
                    {activeTab === "group" ? "You have not added any expenses yet" : "No expenses yet"}
                  </p>
                  <p className="mt-1 text-[15px] text-[var(--sw-muted)]">
                    Add the first one — it takes about ten seconds.
                  </p>
                  <button
                    type="button"
                    onClick={() => setAddExpenseOpen(true)}
                    className={cn(SW_BTN, SW_BTN_MAIN, "mt-4")}
                  >
                    Add an expense
                  </button>
                </div>
              ) : (
                monthBuckets.map((bucket) => (
                  <div key={bucket.monthKey}>
                    <div className="sticky top-0 z-10 border-b border-[var(--sw-line)] bg-[var(--sw-bg-3)] px-4 py-1 text-[13px] font-bold uppercase text-[var(--sw-muted)] max-md:hidden">
                      {bucket.label}
                    </div>
                    {bucket.items.map((it) => {
                      if (it.kind === "payment") {
                        const pay = it.pay;
                        const fromMe = pay.fromUserId === actorUserId;
                        const toMe = pay.toUserId === actorUserId;
                        const from = fromMe ? "You" : (memberNames.get(pay.fromUserId) ?? "Someone");
                        const to = toMe ? "you" : (memberNames.get(pay.toUserId) ?? "someone");
                        const { month, day } = formatShortDate(pay.settledAt.slice(0, 10));
                        return (
                          <React.Fragment key={pay.id}>
                            <button
                              type="button"
                              onClick={() => setOpenPaymentId(pay.id)}
                              className="flex w-full items-center gap-3 border-b border-[var(--sw-line)] px-4 py-2 text-left transition-colors hover:bg-[var(--sw-bg-2)]"
                            >
                              <div className="w-8 shrink-0 text-center leading-none text-[var(--sw-muted)]">
                                <div className="text-[13px] uppercase">{month}</div>
                                <div className="text-[20px]">{day}</div>
                              </div>
                              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--sw-tint)] text-[20px]">
                                💵
                              </div>
                              <p className="min-w-0 flex-1 truncate text-[15px] text-[var(--sw-fg-2)]">
                                {from} paid {to} {formatCents(pay.amountCents, pay.currency)}
                              </p>
                              <div className="w-[110px] shrink-0 text-right">
                                {fromMe ? (
                                  <>
                                    <p className="text-[13px] text-[var(--sw-muted)]">you paid</p>
                                    <p className="text-[17px] font-bold text-[var(--sw-pos)]">{formatCents(pay.amountCents, pay.currency)}</p>
                                  </>
                                ) : toMe ? (
                                  <>
                                    <p className="text-[13px] text-[var(--sw-muted)]">you received</p>
                                    <p className="text-[17px] font-bold text-[var(--sw-neg)]">{formatCents(pay.amountCents, pay.currency)}</p>
                                  </>
                                ) : (
                                  <p className="text-[13px] text-[var(--sw-muted)]">not involved</p>
                                )}
                              </div>
                            </button>
                          </React.Fragment>
                        );
                      }
                      const exp = it.exp;
                      const { month, day } = formatShortDate(exp.expenseDate);
                      const payerIsMe = exp.paidByUserId === actorUserId;
                      const payerName = payerIsMe
                        ? "you"
                        : (memberNames.get(exp.paidByUserId) ?? "Someone");
                      const actorPaid = exp.payers.find((p) => p.userId === actorUserId)?.paidCents ?? 0;
                      const actorOwed = exp.shares.find((s) => s.userId === actorUserId)?.owedCents ?? 0;
                      const actorNet = actorPaid - actorOwed;
                      const isOpenSplit = exp.status === "open";
                      const isOpenParticipant =
                        exp.shares.length === 0 ||
                        exp.shares.some((s) => s.userId === actorUserId) ||
                        actorPaid > 0;
                      const isUnclaimedOpen = isOpenSplit && isOpenParticipant && actorOwed === 0;
                      const groupName =
                        activeTab !== "group" && exp.groupId
                          ? groups.find((g) => g.id === exp.groupId)?.name
                          : activeTab === "friend"
                            ? "No group"
                            : null;
                      // On a person's page the amount is what the expense means between the two of you.
                      const withThem = activeTab === "friend" && selectedFriend && !isOpenSplit ? selectedFriend : null;
                      const between = withThem ? pairEffect(exp, actorUserId, withThem.userId) : 0;
                      // Phones: swipe right to add it again, left for Delete. Not while saving, and not Open splits.
                      const waiting = waitingById.get(exp.id);
                      const unsaved = waiting && !waiting.savedAs ? waiting : null;
                      const canSwipe = isPhone && !unsaved && !isOpenSplit;
                      return (
                        <SavingRow key={exp.id} state={rowSave(exp.id)}>
                        {(phase) => (<>
                        <SwipeRow
                          enabled={canSwipe}
                          onRepeat={() => {
                            setCopyingExpense(exp);
                            setAddExpenseOpen(true);
                          }}
                          // A scanned receipt is kept: it goes back to Bills as unsplit.
                          onDelete={() => void handleDeleteExpense(exp.id, { deleteReceipt: false }).catch((err) => showError(errText(err, "Could not delete the expense.")))}
                        >
                        <button
                          type="button"
                          onClick={() => {
                            if (unsaved) return;
                            if (isOpenSplit && isPhone) {
                              setEditingExpense(exp);
                              setAddExpenseOpen(true);
                              return;
                            }
                            setDetailExpense((cur) => (cur?.id === exp.id ? null : exp));
                          }}
                          data-expense-row={exp.id}
                          aria-busy={unsaved?.state === "saving" || undefined}
                          className={cn(
                            isUnclaimedOpen && "bg-[var(--sw-bg-2)]",
                            "flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-[var(--sw-bg-2)] md:border-b md:border-[var(--sw-line)] md:py-2",
                          )}
                        >
                          <div className="w-9 shrink-0 text-center leading-tight text-[var(--sw-muted)]">
                            <div className="text-[13px] capitalize">{month.toLowerCase()}</div>
                            <div className="text-[17px]">{day}</div>
                          </div>
                          <SaveTile category={exp.category} phase={phase} />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <p className="truncate text-[17px] md:font-bold">{exp.description}</p>
                              {isOpenSplit && (
                                <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-[var(--sw-line-strong)] bg-[var(--sw-bg-2)] px-1.5 py-[1px] text-[11px] font-medium text-[var(--sw-fg-2)]">
                                  <span className="sw-calm-dot h-1.5 w-1.5 rounded-full bg-[var(--sw-pos)]" />
                                  Open
                                </span>
                              )}
                            </div>
                            <p className="truncate text-[15px] text-[var(--sw-muted)] md:hidden">
                              {isOpenSplit
                                ? `${payerIsMe ? "You" : shortName(memberNames.get(exp.paidByUserId) ?? "Someone")} paid ${formatCents(exp.amountCents, exp.currency)} • unfinished`
                                : actorPaid === 0 && actorOwed === 0
                                  ? "You were not involved"
                                  : `${payerIsMe ? "You" : shortName(memberNames.get(exp.paidByUserId) ?? "Someone")} paid ${formatCents(exp.amountCents, exp.currency)}`}
                            </p>
                            {phaseWords(phase) && <p className="text-[13px] text-[var(--sw-muted)]">{phaseWords(phase)}</p>}
                            {unsaved && unsaved.state !== "saving" && (
                              <p className="flex flex-wrap items-center gap-x-3 text-[13px] text-[var(--sw-neg)]">
                                <span className="basis-full">
                                  {unsaved.state === "waiting" ? "Not saved yet" : "Not saved"} · {unsaved.reason}
                                </span>
                                {(
                                  [
                                    // One the server refused has to change first. One it never answered may be
                                    // saved already, so it only goes again as it is: reopened, it could be added twice.
                                    unsaved.state === "waiting"
                                      ? (["Try again", () => void outbox.retry(exp.id)] as const)
                                      : (["Open it", () => reopenWaiting(unsaved)] as const),
                                    [
                                      "Discard",
                                      () => {
                                        outbox.discard(exp.id);
                                        void invalidateAll(); // if the server has it after all, it shows
                                      },
                                    ] as const,
                                  ] as const
                                ).map(([label, act]) => (
                                  <span
                                    key={label}
                                    role="button"
                                    tabIndex={0}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      act();
                                    }}
                                    onKeyDown={(e) => {
                                      if (e.key !== "Enter" && e.key !== " ") return;
                                      e.stopPropagation();
                                      e.preventDefault();
                                      act();
                                    }}
                                    className={cn("shrink-0 py-1 underline", label === "Discard" ? "text-[var(--sw-muted)]" : "font-bold text-[var(--sw-fg)]")}
                                  >
                                    {label}
                                  </span>
                                ))}
                              </p>
                            )}
                            {groupName && (
                              <span className="mt-0.5 inline-block rounded-md bg-[var(--sw-bg-3)] px-1.5 text-[13px] text-[var(--sw-fg-2)]">
                                {groupName}
                              </span>
                            )}
                            {exp.eventId && eventsById.get(exp.eventId) && (
                              <span
                                role="link"
                                tabIndex={0}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setOpenEventId(exp.eventId!);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.stopPropagation();
                                    e.preventDefault();
                                    setOpenEventId(exp.eventId!);
                                  }
                                }}
                                className="ml-1 mt-0.5 inline-flex max-w-full items-center gap-1 truncate rounded-md bg-[var(--sw-tint)] px-1.5 text-[13px] font-bold text-[var(--sw-fg)] first:ml-0"
                              >
                                {eventsById.get(exp.eventId)!.emoji} {eventsById.get(exp.eventId)!.name}
                              </span>
                            )}
                          </div>
                          <div className="hidden w-[110px] shrink-0 text-right md:block">
                            <p className="text-[13px] text-[var(--sw-muted)]">{payerName} paid</p>
                            <p className="text-[17px] font-bold">
                              {formatCents(exp.amountCents, exp.currency)}
                            </p>
                          </div>
                          <div className="shrink-0 text-right md:w-[110px]">
                            {isOpenSplit ? (
                              !isOpenParticipant ? (
                                <p className="text-[15px] text-[var(--sw-muted)]">not involved</p>
                              ) : isUnclaimedOpen ? (
                                <p className="text-[14px] text-[var(--sw-muted)]">tap to claim</p>
                              ) : (
                                <>
                                  <p className="text-[13px] text-[var(--sw-muted)]">your share</p>
                                  <p className="text-[17px] font-bold text-[var(--sw-neg)]">
                                    {formatCents(actorOwed, exp.currency)}
                                  </p>
                                </>
                              )
                            ) : withThem ? (
                              between === 0 ? (
                                <p className="text-[15px] text-[var(--sw-muted)]">even</p>
                              ) : (
                                <>
                                  <p className={cn("text-[15px] md:text-[13px] md:text-[var(--sw-muted)]", between > 0 ? "text-[var(--sw-pos)]" : "text-[var(--sw-neg)]")}>
                                    {between > 0 ? "owes you" : "you owe"}
                                  </p>
                                  <p className={cn("text-[17px] font-bold", between > 0 ? "text-[var(--sw-pos)]" : "text-[var(--sw-neg)]")}>
                                    {formatCents(Math.abs(between), exp.currency)}
                                  </p>
                                </>
                              )
                            ) : actorNet > 0 ? (
                              <>
                                <p className="text-[15px] text-[var(--sw-pos)] md:text-[13px] md:text-[var(--sw-muted)]">you get</p>
                                <p className="text-[17px] font-bold text-[var(--sw-pos)]">
                                  {formatCents(actorNet, exp.currency)}
                                </p>
                              </>
                            ) : actorNet < 0 ? (
                              <>
                                <p className="text-[15px] text-[var(--sw-neg)] md:text-[13px] md:text-[var(--sw-muted)]">your share</p>
                                <p className="text-[17px] font-bold text-[var(--sw-neg)]">
                                  {formatCents(-actorNet, exp.currency)}
                                </p>
                              </>
                            ) : actorPaid > 0 || actorOwed > 0 ? (
                              <p className="text-[15px] text-[var(--sw-muted)]">no balance</p>
                            ) : (
                              <p className="text-[15px] text-[var(--sw-muted)]">not involved</p>
                            )}
                          </div>
                        </button>
                        </SwipeRow>
                        <AnimatePresence initial={false}>
                          {!isPhone && detailExpense?.id === exp.id && (
                            <ExpenseDetailInline
                              key="detail"
                              expense={exp}
                              memberNames={memberNames}
                                                comments={commentsQuery.data ?? []}
                              history={historyQuery.data ?? []}
                              loadingComments={commentsQuery.loading}
                              receiptImage={receiptQuery.data ?? null}
                              onAddComment={handleAddComment}
                              onNudge={exp.status === "open" ? () => handleNudgeOpenSplit(exp.id) : undefined}
                              moveTargets={moveTargetsFor(exp)}
                              onMove={(gid) => moveExpense(exp, gid)}
                              onEdit={() => {
                                setEditingExpense(exp);
                                setAddExpenseOpen(true);
                              }}
                              onCopy={() => {
                                setCopyingExpense(exp);
                                setAddExpenseOpen(true);
                              }}
                              onDeleteExpense={async (id, o) => {
                                await handleDeleteExpense(id, o);
                                setDetailExpense(null);
                              }}
                            />
                          )}
                        </AnimatePresence>
                        </>)}
                        </SavingRow>
                      );
                    })}
                  </div>
                ))
              ))}

            {/* ── ACTIVITY ──────────────────────────────────────── */}
            {activeTab === "activity" && isPhone && (
              <h2 className="hidden px-4 pb-2 pt-5 text-[20px] font-bold md:block">Activity</h2>
            )}
            {/* OL-12: "Nothing here yet" only once the server has said so; rows from a server without OL-18's fields wait for the expenses they describe, so they don't change after they appear. */}
            {activeTab === "activity" &&
              (activityQuery.data === null && activityQuery.error ? (
                <div className="px-8 py-16 text-center">
                  <p className="text-[17px] font-bold">Couldn&apos;t load your activity</p>
                  <p className="mt-1 text-[15px] text-[var(--sw-muted)]">Check your connection and try again.</p>
                  <button type="button" onClick={() => activityQuery.reload()} className="mt-4 h-11 rounded-full border border-[var(--sw-line-strong)] px-5 text-[15px] font-bold">
                    Try again
                  </button>
                </div>
              ) : activityQuery.data === null || (everyExpenseQuery.loading && activityQuery.data.some(needsExpense)) ? (
                <ActivitySkeleton />
              ) : activityQuery.data.length === 0 ? (
                <div className="px-8 py-16 text-center">
                  <div className="text-[48px]" aria-hidden>🗒️</div>
                  <p className="mt-2 text-[20px] font-bold">Nothing here yet</p>
                  <p className="mt-1 text-[15px] text-[var(--sw-muted)]">
                    Expenses, payments and comments from you and your friends show up here.
                  </p>
                  <button
                    type="button"
                    onClick={() => setAddExpenseOpen(true)}
                    className={cn(SW_BTN, SW_BTN_MAIN, "mt-4")}
                  >
                    Add an expense
                  </button>
                </div>
              ) : (
                activityQuery.data.map((item, idx, arr) => {
                  const day = activityDay(item.createdAt);
                  const exp = item.expenseId ? (everyExpense ?? allExpenses).find((e) => e.id === item.expenseId) : undefined;
                  const row = activityRow(item, {
                    me: actorUserId,
                    myNames,
                    nameOf: (id) => personNames.get(id),
                    expense: exp && {
                      title: exp.description,
                      category: exp.category,
                      myNetCents:
                        exp.status === "open"
                          ? 0
                          : (exp.payers.find((p) => p.userId === actorUserId)?.paidCents ?? 0) -
                            (exp.shares.find((x) => x.userId === actorUserId)?.owedCents ?? 0),
                    },
                  });
                  return (
                    <React.Fragment key={item.id}>
                      {(idx === 0 || day !== activityDay(arr[idx - 1]!.createdAt)) && (
                        <h3 className={cn("px-4 pb-1 text-[13px] font-bold leading-[18px] text-[var(--sw-muted)]", idx === 0 ? "pt-2.5" : "pt-3.5")}>{day}</h3>
                      )}
                      <ActivityLine row={row} onOpen={() => void openActivity(item, exp)} />
                    </React.Fragment>
                  );
                })
              ))}

            {/* ── RECURRING ─────────────────────────────────────── */}
            {activeTab === "recurring" &&
              ((recurringQuery.data ?? []).length === 0 ? (
                <p className="px-8 py-16 text-center text-[15px] text-[var(--sw-muted)]">
                  No recurring expenses. Choose &ldquo;Repeat&rdquo; when adding rent or a
                  subscription.
                </p>
              ) : (
                (recurringQuery.data ?? []).map((rule) => (
                  <button
                    key={rule.id}
                    type="button"
                    onClick={() => setRecurringRule(rule)}
                    className="flex w-full items-center gap-3 border-b border-[var(--sw-line)] px-4 py-3 text-left hover:bg-[var(--sw-bg-2)]"
                  >
                    <span
                      className={cn(
                        "flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px]",
                        rule.active ? "bg-[var(--sw-accent-fill)] text-[var(--sw-on-accent-fill)]" : "bg-[var(--sw-bg-3)] text-[var(--sw-muted)]",
                      )}
                    >
                      <Repeat className="h-5 w-5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={cn("block truncate text-[17px] font-bold", !rule.active && "text-[var(--sw-muted)]")}>{rule.description}</span>
                      <span className="block text-[13px] text-[var(--sw-muted)]">
                        {rule.active
                          ? `${rule.cadence === "biweekly" ? "Every 2 weeks" : rule.cadence[0]!.toUpperCase() + rule.cadence.slice(1)} · next ${new Date(`${rule.nextRunDate}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" })}`
                          : "Paused"}
                      </span>
                    </span>
                    <span className="text-[17px] font-bold tabular-nums">{formatCents(rule.amountCents, rule.currency)}</span>
                    <ChevronRight className="h-5 w-5 shrink-0 text-[var(--sw-muted)]" />
                  </button>
                ))
              ))}
          </motion.main>

          {/* ── Right sidebar ───────────────────────────────────── */}
          <aside className="sticky top-0 hidden w-[220px] shrink-0 px-4 pt-4 text-[15px] lg:block">
            {activeTab === "group" && selectedGroup ? (
              <>
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="text-[13px] font-bold uppercase text-[var(--sw-muted)]">Group balances</h3>
                  <button
                    type="button"
                    onClick={() => handleExportCsv(selectedGroup.id)}
                    title="Export CSV"
                    className="text-[var(--sw-muted)] hover:text-[var(--sw-fg)]"
                  >
                    <Download className="h-3.5 w-3.5" />
                  </button>
                </div>
                {(groupBalances?.members ?? selectedGroup.members.map((m) => ({
                  userId: m.userId,
                  displayName: m.displayName,
                  avatarColor: m.avatarColor,
                  balances: [],
                }))).map((m) => {
                  const b = m.balances[0];
                  return (
                    <div key={m.userId} className="mb-3 flex items-center gap-2.5">
                      <Avatar name={m.displayName} seed={m.userId} size={36} />
                      <div className="min-w-0">
                        <p className="truncate font-bold">
                          {m.userId === actorUserId ? "You" : m.displayName}
                        </p>
                        {!b || b.amountCents === 0 ? (
                          <p className="text-[13px] text-[var(--sw-muted)]">settled up</p>
                        ) : b.amountCents > 0 ? (
                          <p className="text-[13px] text-[var(--sw-pos)]">
                            gets back {formatCents(b.amountCents, b.currency)}
                          </p>
                        ) : (
                          <p className="text-[13px] text-[var(--sw-neg)]">
                            owes {formatCents(-b.amountCents, b.currency)}
                          </p>
                        )}
                      </div>
                      {m.userId !== actorUserId && (!b || b.amountCents === 0) && (
                        <button
                          type="button"
                          title={`Remove ${m.displayName} from group`}
                          aria-label={`Remove ${m.displayName} from group`}
                          onClick={() => handleRemoveMember(selectedGroup.id, m.userId, m.displayName)}
                          className="ml-auto text-[17px] leading-none text-[var(--sw-line-strong)] hover:text-[var(--sw-err-fg)]"
                        >
                          ×
                        </button>
                      )}
                    </div>
                  );
                })}
                {showAddMember ? (
                  <form onSubmit={handleAddMember} className="mt-2 space-y-2">
                    <input
                      autoFocus
                      type="text"
                      value={addMemberName}
                      onChange={(e) => setAddMemberName(e.target.value)}
                      placeholder="Name"
                      className="w-full rounded-xl border border-[var(--sw-line-strong)] bg-[var(--sw-bg)] px-2 py-1 text-[15px] outline-none focus:border-[var(--sw-accent)]"
                    />
                    <button type="submit" className={cn(SW_BTN, SW_BTN_MAIN, "w-full")}>
                      Add person
                    </button>
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowAddMember(true)}
                    className="mt-1 inline-flex items-center gap-1 text-[13px] text-[var(--sw-link)] hover:underline"
                  >
                    <UserPlus className="h-3.5 w-3.5" /> Add people to group
                  </button>
                )}
                <div className="mt-6 border-t border-[var(--sw-line)] pt-3">
                  <CategoryChart expenses={allExpenses} compact />
                </div>
                {groupBalances?.totalSpent.length ? (
                  <p className="mt-4 border-t border-[var(--sw-line)] pt-3 text-[13px] text-[var(--sw-muted)]">
                    Total spent: {formatBalancesList(groupBalances.totalSpent)}
                  </p>
                ) : null}
                <button
                  type="button"
                  onClick={() => handleExportCsv(selectedGroup.id, "splitwise")}
                  className="mt-3 block text-[13px] text-[var(--sw-link)] hover:underline"
                >
                  Export group (CSV)
                </button>
                {!isPersonalView && (
                  <button
                  type="button"
                  onClick={() => handleCopyInvite(selectedGroup.inviteCode)}
                  className="mt-3 inline-flex items-center gap-1 text-[13px] text-[var(--sw-muted)] hover:text-[var(--sw-fg)]"
                >
                  <UserPlus className="h-3.5 w-3.5" /> Invite
                </button>
                )}
              </>
            ) : activeTab === "friend" && selectedFriend ? (
              <>
                <h3 className="mb-3 text-[13px] font-bold uppercase text-[var(--sw-muted)]">Your balance</h3>
                {selectedFriend.netBalances.length === 0 ? (
                  <p className="text-[var(--sw-muted)]">You are all settled up.</p>
                ) : (
                  selectedFriend.netBalances.map((b) => (
                    <p
                      key={b.currency}
                      className={b.amountCents > 0 ? "text-[var(--sw-pos)]" : "text-[var(--sw-neg)]"}
                    >
                      {b.amountCents > 0
                        ? `${selectedFriend.displayName} owes you`
                        : `You owe ${selectedFriend.displayName}`}
                      <br />
                      <strong className="text-[20px]">
                        {formatCents(Math.abs(b.amountCents), b.currency)}
                      </strong>
                      {(b.amountCents > 0 || selectedFriend.userId.startsWith("frn_")) && (
                        <button
                          type="button"
                          onClick={() => handleRemind(selectedFriend.displayName, b.amountCents, b.currency, selectedFriend.userId)}
                          className="mt-1 block text-[13px] text-[var(--sw-link)] hover:underline"
                        >
                          {!selectedFriend.userId.startsWith("frn_")
                            ? "Send a reminder"
                            : b.amountCents > 0
                              ? `Ask ${shortName(selectedFriend.displayName)} to pay`
                              : `Tell ${shortName(selectedFriend.displayName)} you’ve paid`}
                        </button>
                      )}
                    </p>
                  ))
                )}
                {friendRequests.length > 0 && <div className="mt-4 space-y-3">{requestPanels(selectedFriend.displayName)}</div>}
                {friendLines.length > 0 && (
                  <ul className="mt-3 space-y-1 border-l-2 border-[var(--sw-line-strong)] pl-3 text-[13px] text-[var(--sw-fg-2)]">
                    {friendLines.map((l, i) => (
                      <PairLineItem key={i} line={l} name={shortName(selectedFriend.displayName)} />
                    ))}
                  </ul>
                )}
              </>
            ) : (
              <>
                <h3 className="mb-2 text-[13px] font-bold uppercase text-[var(--sw-muted)]">SplitEco</h3>
                <button
                  type="button"
                  onClick={() => setShortcutsOpen(true)}
                  className="mb-2 text-[13px] text-[var(--sw-link)] hover:underline"
                >
                  Keyboard shortcuts <kbd className="rounded-md border border-[var(--sw-line-strong)] px-1 text-[13px]">?</kbd>
                </button>
                <p className="text-[13px] leading-relaxed text-[var(--sw-muted)]">
                  Unlimited expenses, debt simplification, and CSV export — no daily limits.
                </p>
                <button
                  type="button"
                  onClick={() => handleSettleUpClick()}
                  className="mt-3 block text-[13px] text-[var(--sw-link)] hover:underline"
                >
                  Settle all balances
                </button>
                <button
                  type="button"
                  onClick={() => handleExportCsv()}
                  className="mt-3 inline-flex items-center gap-1 text-[13px] text-[var(--sw-link)] hover:underline"
                >
                  <Download className="h-3.5 w-3.5" /> Export all as CSV
                </button>
                <button
                  type="button"
                  onClick={() => openJoin()}
                  className="mt-2 flex items-center gap-1 text-[13px] text-[var(--sw-muted)] hover:text-[var(--sw-fg)]"
                >
                  <Settings className="h-3.5 w-3.5" /> Join with a code
                </button>
                {showJoinInvite && (
                  <form onSubmit={handleJoinInvite} className="mt-2 space-y-2">
                    <input
                      type="text"
                      value={inviteCodeInput}
                      onChange={(e) => setInviteCodeInput(e.target.value)}
                      placeholder="Invite code"
                      className="w-full rounded-xl border border-[var(--sw-line-strong)] bg-[var(--sw-bg)] px-2 py-1 text-[13px] outline-none"
                    />
                    <button type="submit" className={cn(SW_BTN, SW_BTN_MAIN, "w-full")}>
                      Join group
                    </button>
                  </form>
                )}
              </>
            )}
          </aside>
        </div>
      </div>

      {/* Mobile (OL-9, OL-14): five places, and Add just above the bar's right end: a labelled pill that
          shrinks to its plus when the page scrolls down, and opens again on the way up.
          iPhones get a floating bar; Android and every other phone a flat one docked to the bottom edge. */}
      <div
        aria-hidden
        className={cn((nativeTabs || !iosLook) && "hidden", "sw-home-card sw-nav-fade pointer-events-none fixed inset-x-0 bottom-0 z-40 h-[calc(env(safe-area-inset-bottom)+92px)] bg-gradient-to-t from-[var(--sw-bg)] from-40% to-transparent md:hidden")}
      />
      <nav
        ref={webNavRef}
        aria-label="Main"
        aria-hidden={nativeTabs || undefined}
        // MB-10: under the native bar it stays laid out but invisible (see isCovered).
        style={nativeTabs ? { opacity: 0 } : undefined}
        className={cn(
          "sw-home-card sw-nav-web fixed z-50 grid items-center md:hidden",
          !iosLook && "sw-home-foot",
          iosLook
            ? "sw-glass bottom-[max(10px,env(safe-area-inset-bottom))] inset-x-3 grid-cols-5 rounded-[26px] border border-[var(--sw-line)] bg-[var(--sw-bg)] px-1.5 py-1.5 shadow-[0_6px_24px_rgba(0,0,0,0.10)] dark:bg-[var(--sw-bg-2)] dark:shadow-[0_6px_24px_rgba(0,0,0,0.45)]"
            : "inset-x-0 bottom-0 h-[calc(env(safe-area-inset-bottom)+68px)] grid-cols-5 border-t border-[var(--sw-line)] bg-[var(--sw-bg)] px-1 pb-[env(safe-area-inset-bottom)]",
        )}
      >
        {(
          [
            ["friends", "Home", HomeIcon],
            ["groups", "Groups", Users],
            ["personal", "Personal", Wallet],
            ["activity", "Activity", ActivityIcon],
            ["account", "Account", null],
          ] as const
        ).map(([id, label, Icon]) => {
          const active = navTab === id;
          return (
            <button
              key={id}
              type="button"
              aria-current={active ? "page" : undefined}
              onClick={() => (id === "personal" ? void openPersonal() : goTab(id))}
              className={cn(
                "sw-glass-tab flex flex-col items-center gap-[3px] py-1 text-[11px] leading-none transition-colors",
                active ? "font-semibold text-[var(--sw-fg)]" : "font-medium text-[var(--sw-muted)]",
              )}
            >
              {Icon ? (
                <Icon className="h-[22px] w-[22px]" strokeWidth={active ? 2.25 : 1.75} />
              ) : (
                <span className={cn("block rounded-full", active ? "ring-[1.5px] ring-[var(--sw-fg)] ring-offset-1 ring-offset-[var(--sw-bg)] dark:ring-offset-[var(--sw-bg-2)]" : "opacity-80")}>
                  <MyAvatar url={myAvatarUrl} seed={actorUserId} name={actorName} size={22} />
                </span>
              )}
              <span>{label}</span>
            </button>
          );
        })}
      </nav>
      {/* The iPhone app draws its own Add beside its own bar. */}
      {!nativeTabs && (
        <button
          type="button"
          aria-label="Add expense"
          onClick={() => setAddExpenseOpen(true)}
          className={cn(
            "sw-home-card sw-add sw-glass-add fixed right-4 z-50 flex h-14 items-center overflow-hidden rounded-full bg-[var(--sw-main)] pl-4 text-[var(--sw-on-main)] shadow-[0_4px_14px_rgba(0,0,0,0.25)] active:scale-95 md:hidden",
            webAddCompact ? "w-14" : "w-[152px]",
            iosLook ? "bottom-[calc(max(10px,env(safe-area-inset-bottom))+68px)]" : "bottom-[calc(env(safe-area-inset-bottom)+80px)]",
          )}
        >
          <svg className="shrink-0" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
            <path d="M12 5v14M5 12h14" />
          </svg>
          <span
            className={cn(
              "ml-1.5 whitespace-nowrap text-[15px] font-semibold transition-opacity duration-200 motion-reduce:transition-none",
              webAddCompact && "opacity-0",
            )}
          >
            Add expense
          </span>
        </button>
      )}

      {flight && <SaveFlight key={flight.expense.id} flight={flight} onLanded={() => setFlight(null)} />}
      <p className="sr-only" role="status" aria-live="polite">
        {spoken}
      </p>
      <AddExpenseSheet
        open={addExpenseOpen}
        onDelete={(id) => handleDeleteExpense(id)}
        onClose={() => {
          setAddExpenseOpen(false);
          setEditingExpense(null);
          setCopyingExpense(null);
          setReopening(false);
          setBillToSplit(null);
          setScanOnOpen(false);
          setSharedFile(null);
          setAddEventId(null);
        }}
        editExpense={editingExpense}
        editReceiptImage={editReceiptQuery.data ?? null}
        copyExpense={copyingExpense}
        copyKeepsDate={reopening}
        intoRow={!!flight}
        // Editing, an expense can only move between groups of the space it was added in.
        groups={editingExpense ? groups.filter((g) => g.orgId === editingExpense.orgId || g.id === editingExpense.groupId) : groups}
        start={addStart}
        pastExpenses={everyExpense ?? allExpenses}
        actorUserId={actorUserId}
        actorName={actorName}
        allParticipants={allParticipants}
        findContacts={canReadContacts() ? (fresh?: boolean, quiet?: boolean) => findContactsOnSplitEco(client, orgId, fresh, quiet) : undefined}
        createPerson={async (name: string) => {
          const { friend } = await client.splits.addFriend(orgId, { displayName: name });
          void queryClient.invalidateQueries({ queryKey: qk.splitBalances(orgId) });
          return { userId: friend.userId, displayName: friend.displayName, avatarColor: friend.avatarColor };
        }}
        onSubmit={handleCreateExpense}
        startBill={billToSplit}
        startWithScan={scanOnOpen}
        sharedFile={sharedFile}
        scanApi={{
          scan: async (image, mediaType, hint) => {
            try {
              return (await client.splits.scan(orgId, { image, mediaType, hint })).scan as ScanResult;
            } catch (err) {
              const msg = errText(err, "");
              if (/not found|ai_unavailable|unavailable/i.test(msg)) throw new Error("Bill scanning isn't switched on yet.");
              if (/rate|429/i.test(msg)) throw new Error("That's a lot of scans — try again in a little while.");
              throw new Error("We couldn't read that photo. Try a clearer one.");
            }
          },
          saveBill: async (result, imageDataUrl) => {
            const r = await client.splits.saveBill(orgId, { scan: result as unknown as Parameters<typeof client.splits.saveBill>[1]["scan"], image: imageDataUrl });
            void queryClient.invalidateQueries({ queryKey: ["splitBills", orgId] });
            return r.bill.id;
          },
          onSavedForLater: () => {
            setAddExpenseOpen(false);
            showToast("Saved to Bills — split it whenever you're ready");
          },
        }}
        events={groupEvents}
        defaultEventId={addEventId}
        onCreateEvent={async (groupId, name) => {
          const { event } = await client.splits.createEvent(orgId, groupId, { name });
          await queryClient.invalidateQueries({ queryKey: ["splitEvents", orgId] });
          return event;
        }}
      />
      <AnimatePresence>
        {insightsOpen && (
          <InsightsPage
            key="insights"
            start={insightsStart ?? null}
            personNames={personNames}
            me={actorUserId}
            expenses={insightsQuery.data ?? everyExpense ?? []}
            loading={insightsQuery.loading}
            limit={insightsQuery.data ? INSIGHTS_LIMIT : Number.POSITIVE_INFINITY}
            primaryCurrency={resolveDefaultCurrency(defaultCurrency)}
            personalGroupId={personalGroup?.id ?? null}
            groupNames={groupNames}
            loadInsights={async (q) => (await client.splits.getInsights(orgId, q)).insights}
            loadExpenses={async (f) => (await client.splits.listExpenses(orgId, f)).expenses}
            onBack={closeInsights}
            onExpense={openSaved}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {eventsOpen && selectedGroup && (
          <EventsListPage
            key="events"
            group={selectedGroup}
            events={groupEvents}
            expenses={allExpenses}
            actorUserId={actorUserId}
            loading={eventsQuery.loading}
            onBack={() => setEventsOpen(false)}
            onOpen={(id) => setOpenEventId(id)}
            onCreate={async (v) => {
              const { event } = await client.splits.createEvent(orgId, selectedGroup.id, v);
              await queryClient.invalidateQueries({ queryKey: ["splitEvents", orgId] });
              setOpenEventId(event.id);
            }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {openEvent && selectedGroup && (
          <EventPage
            key={openEvent.id}
            group={selectedGroup}
            event={openEvent}
            expenses={eventExpenses(openEvent.id)}
            actorUserId={actorUserId}
            memberNames={memberNames}
            chart={<CategoryChart expenses={eventExpenses(openEvent.id)} />}
            onBack={() => setOpenEventId(null)}
            onAddExpense={() => {
              setAddEventId(openEvent.id);
              setAddExpenseOpen(true);
            }}
            onOpenExpense={openSaved}
            saveOf={rowSave}
            onSave={async (v) => {
              await client.splits.updateEvent(orgId, openEvent.id, v);
              await queryClient.invalidateQueries({ queryKey: ["splitEvents", orgId] });
              showToast(`Saved "${v.name}"`);
            }}
            onDelete={async () => {
              if (!(await askConfirm(`Delete "${openEvent.name}"?`, "Its expenses stay in the group; they just won't be in an event any more.", "Delete event"))) return;
              try {
                await client.splits.deleteEvent(orgId, openEvent.id);
              } catch (err) {
                showError(errText(err, "Could not delete the event. Try again."));
                return;
              }
              setOpenEventId(null);
              await invalidateAll();
              showToast(`Deleted "${openEvent.name}"`);
            }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {(isPhone || openEventId || detailOverlay || insightsOpen) && detailExpense && (
          <ExpenseDetailPage
            key={detailExpense.id}
            expense={detailExpense}
            groupName={groups.find((g) => g.id === detailExpense.groupId)?.name ?? null}
            memberNames={memberNames}
            comments={commentsQuery.data ?? []}
            history={historyQuery.data ?? []}
            loadingComments={commentsQuery.loading}
            receiptImage={receiptQuery.data ?? null}
            onBack={() => setDetailExpense(null)}
            onAddComment={handleAddComment}
            moveTargets={moveTargetsFor(detailExpense)}
            onMove={(gid) => moveExpense(detailExpense, gid)}
            onEdit={() => {
              setEditingExpense(detailExpense);
              setAddExpenseOpen(true);
            }}
            onCopy={() => {
              setCopyingExpense(detailExpense);
              setAddExpenseOpen(true);
            }}
            onDeleteExpense={async (id, o) => {
              await handleDeleteExpense(id, o);
              setDetailExpense(null);
            }}
          />
        )}
      </AnimatePresence>



      {/* ── Account pages ────────────────────────────────────────── */}
      <AnimatePresence>
        {accountPage && (
          <motion.div
            key={accountPage}
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}
            className="fixed inset-0 z-[60] flex flex-col bg-[var(--sw-bg)] text-[var(--sw-fg)]"
            role="dialog"
          >
            <header className="flex shrink-0 items-center gap-3 border-b border-[var(--sw-line)] px-4 pb-3 pt-[max(12px,calc(env(safe-area-inset-top)_+_4px))]">
              <button type="button" aria-label="Back" onClick={() => setAccountPage(null)} className={ROUND_BTN}>
                <BackIcon />
              </button>
              <h2 className="text-[20px] font-bold">
                {({
                  profile: "Profile",
                  code: "Your code",
                  payments: "Payments",
                  phone: "Phone number",
                  email: "Email and Google",
                  join: "Join a group",
                  appearance: "Appearance",
                  currency: "Default currency",
                  about: "About SplitEco",
                  ai: "AI connectors",
                  apps: "Connected apps",
                  install: "Install SplitEco",
                  notifications: "Notifications",
                  bills: "Bills",
                  budgets: "Budgets",
                } as const)[accountPage]}
              </h2>
            </header>
            <div className="mx-auto w-full max-w-[520px] min-h-0 flex-1 overflow-y-auto px-4 pb-[calc(env(safe-area-inset-bottom)+24px)] pt-6">
              {accountPage === "profile" && (
                <form
                  className="flex flex-col gap-5"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const name = nameDraft.trim();
                    if (!name) return;
                    setSavingName(true);
                    try {
                      await client.auth.updateProfile({ displayName: name });
                      await queryClient.invalidateQueries({ queryKey: qk.profile() });
                      showToast("Name saved");
                      setAccountPage(null);
                    } catch (err) {
                      showError(errText(err, "Could not save your name"));
                    } finally {
                      setSavingName(false);
                    }
                  }}
                >
                  <ProfilePhotoPicker
                    url={myAvatarUrl}
                    seed={actorUserId}
                    name={actorName}
                    onSave={async (avatarUrl) => {
                      await client.auth.updateProfile({ avatarUrl } as Parameters<typeof client.auth.updateProfile>[0]);
                      await queryClient.invalidateQueries({ queryKey: qk.profile() });
                      showToast(avatarUrl ? "Photo updated" : "Photo removed");
                    }}
                  />
                  <label className="block">
                    <span className="text-[15px] text-[var(--sw-muted)]">Your name</span>
                    <input
                      value={nameDraft}
                      onChange={(e) => setNameDraft(e.target.value)}
                      maxLength={80}
                      className="mt-1 w-full border-0 border-b-2 border-[var(--sw-line-strong)] bg-transparent pb-1 text-[22px] focus:border-[var(--sw-accent)]"
                    />
                  </label>
                  <div>
                    <span className="text-[15px] text-[var(--sw-muted)]">Email</span>
                    <p className="mt-1 text-[17px]">{profileQuery.data?.email}</p>
                    <p className="text-[13px] text-[var(--sw-muted)]">Your sign-in email can&rsquo;t be changed here.</p>
                  </div>
                  <button
                    type="submit"
                    disabled={savingName || !nameDraft.trim() || nameDraft.trim() === (profileQuery.data?.displayName ?? actorName)}
                    className="h-12 rounded-full bg-[var(--sw-main)] text-[17px] font-bold text-[var(--sw-on-main)] disabled:opacity-40"
                  >
                    {savingName ? "Saving…" : "Save"}
                  </button>
                </form>
              )}

              {accountPage === "code" && (
                <div className="text-center">
                  {myQr ? (
                    <>
                      <img src={myQr} alt="Your UPI QR code" width={260} height={260} className="mx-auto rounded-[16px] bg-white p-3" />
                      <p className="mt-4 text-[20px] font-bold">{actorName}</p>
                      <p className="text-[17px] text-[var(--sw-muted)]">{upiOf(actorUserId)}</p>
                      <p className="mt-3 text-[15px] text-[var(--sw-muted)]">Anyone can scan this with a UPI app to pay you.</p>
                    </>
                  ) : (
                    <>
                      <p className="text-[17px]">Add your UPI ID to get a code people can scan to pay you.</p>
                      <button
                        type="button"
                        onClick={() => {
                          setUpiDraft("");
                          setUpiError(null);
                          setAccountPage("payments");
                        }}
                        className="mt-5 h-12 rounded-full bg-[var(--sw-main)] px-6 text-[17px] font-bold text-[var(--sw-on-main)]"
                      >
                        Add UPI ID
                      </button>
                    </>
                  )}
                </div>
              )}

              {accountPage === "payments" && (
                <form
                  className="flex flex-col gap-4"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const v = upiDraft.trim();
                    if (!UPI_ID_RE.test(v)) return setUpiError("Enter a UPI ID like name@okhdfcbank.");
                    try {
                      await saveUpi(actorUserId, v);
                      setUpiError(null);
                      showToast("UPI ID saved");
                      setAccountPage(null);
                    } catch (err) {
                      setUpiError(errText(err, "Could not save your UPI ID"));
                    }
                  }}
                >
                  <p className="text-[17px] text-[var(--sw-fg-2)]">
                    Friends who owe you can settle up in one tap: SplitEco opens their UPI app with your ID and the amount filled in.
                  </p>
                  <label className="block">
                    <span className="text-[15px] text-[var(--sw-muted)]">Your UPI ID</span>
                    <input
                      value={upiDraft}
                      onChange={(e) => setUpiDraft(e.target.value)}
                      placeholder="yourname@okhdfcbank"
                      autoComplete="off"
                      className="mt-1 w-full border-0 border-b-2 border-[var(--sw-line-strong)] bg-transparent pb-1 text-[22px] focus:border-[var(--sw-accent)]"
                    />
                  </label>
                  {upiError && <p className="text-[15px] text-[var(--sw-err-fg)]">{upiError}</p>}
                  <button type="submit" className="h-12 rounded-full bg-[var(--sw-main)] text-[17px] font-bold text-[var(--sw-on-main)]">
                    Save
                  </button>
                  {upiOf(actorUserId) && (
                    <button
                      type="button"
                      onClick={async () => {
                        if (!(await askConfirm("Remove your UPI ID?", "Friends will no longer be able to pay you in one tap.", "Remove"))) return;
                        await saveUpi(actorUserId, null);
                        showToast("UPI ID removed");
                        setAccountPage(null);
                      }}
                      className="text-[17px] text-[var(--sw-err-fg)]"
                    >
                      Remove my UPI ID
                    </button>
                  )}
                  <p className="text-[13px] text-[var(--sw-muted)]">Only people in your groups see it.</p>
                </form>
              )}

              {accountPage === "join" && (
                <form
                  className="flex flex-col gap-4"
                  onSubmit={async (e) => {
                    await handleJoinInvite(e);
                    setAccountPage(null);
                  }}
                >
                  <p className="text-[17px] text-[var(--sw-fg-2)]">Ask someone in the group for its invite code.</p>
                  <input
                    value={inviteCodeInput}
                    onChange={(e) => setInviteCodeInput(e.target.value)}
                    placeholder="Invite code"
                    autoComplete="off"
                    className="w-full border-0 border-b-2 border-[var(--sw-line-strong)] bg-transparent pb-1 text-[22px] tracking-wide focus:border-[var(--sw-accent)]"
                  />
                  <button
                    type="submit"
                    disabled={!inviteCodeInput.trim()}
                    className="h-12 rounded-full bg-[var(--sw-main)] text-[17px] font-bold text-[var(--sw-on-main)] disabled:opacity-40"
                  >
                    Join group
                  </button>
                </form>
              )}

              {accountPage === "appearance" && (
                <div className="grid grid-cols-2 gap-3">
                  {(
                    [
                      ["system", `linear-gradient(135deg,${APP_BACKGROUND.light} 50%,${APP_BACKGROUND.gray} 50%)`],
                      ["light", APP_BACKGROUND.light],
                      ["dark", APP_BACKGROUND.gray],
                      ["black", APP_BACKGROUND.black],
                    ] as const
                  ).map(([id, bg]) => (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={theme === id}
                      onClick={() => {
                        setTheme(id);
                        saveAppTheme(id);
                      }}
                      className={cn(
                        "flex flex-col items-center gap-2 rounded-[14px] border-2 p-3 text-[17px]",
                        theme === id ? "border-[var(--sw-accent)] font-bold" : "border-[var(--sw-line)]",
                      )}
                    >
                      <span className="h-20 w-full rounded-xl border border-[var(--sw-line)]" style={{ background: bg }} />
                      {APP_THEME_LABELS[id]}
                    </button>
                  ))}
                </div>
              )}

              {accountPage === "currency" && (
                <div>
                  <p className="mb-3 text-[15px] text-[var(--sw-muted)]">Your main currency on Home, and the one new expenses outside a group start in.</p>
                  <ul className="divide-y divide-[var(--sw-line)] border-y border-[var(--sw-line)]">
                    {CURRENCIES.map((c) => (
                      <li key={c.code}>
                        <button
                          type="button"
                          onClick={() => {
                            setDefaultCurrency(c.code);
                            try {
                              window.localStorage.setItem("opensplit.defaultCurrency", c.code);
                            } catch {
                              // storage blocked
                            }
                            showToast(`Default currency: ${c.code}`);
                            setAccountPage(null);
                          }}
                          className="flex w-full items-center justify-between px-1 py-3 text-left text-[17px]"
                        >
                          {c.label}
                          {resolveDefaultCurrency(defaultCurrency) === c.code && <Check className="h-5 w-5 text-[var(--sw-fg)]" />}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {accountPage === "ai" && <AiConnectorsPage />}

              {accountPage === "apps" && <ConnectedAppsPage askConfirm={askConfirm} />}

              {accountPage === "budgets" && (
                <BudgetsPage
                  me={actorUserId}
                  expenses={insightsQuery.data}
                  budgets={budgetsQuery.data?.ready ? budgetsQuery.data.budgets : null}
                  loading={budgetsQuery.loading || insightsQuery.loading}
                  onRetry={() => {
                    budgetsQuery.reload();
                    insightsQuery.reload();
                  }}
                  primaryCurrency={resolveDefaultCurrency(defaultCurrency)}
                  personalGroupId={personalGroup?.id ?? null}
                  onSave={async (budget) => {
                    await client.splits.setBudget(orgId, budget);
                    await queryClient.invalidateQueries({ queryKey: ["splitBudgets", orgId] });
                  }}
                  onRemove={async (budget) => {
                    await client.splits.deleteBudget(orgId, budget);
                    await queryClient.invalidateQueries({ queryKey: ["splitBudgets", orgId] });
                  }}
                />
              )}

              {accountPage === "bills" && (
                <BillsList
                  bills={billsQuery.data ?? []}
                  loading={billsQuery.loading}
                  usage={billUsageQuery.data ?? null}
                  onExpiryChange={async (next) => {
                    try {
                      await client.splits.setBillSettings(orgId, { expirePending: next });
                    } catch (err) {
                      showError(errText(err, "Could not save that. Try again."));
                      throw err;
                    }
                    await queryClient.invalidateQueries({ queryKey: ["splitBills", orgId] });
                  }}
                  onScan={() => {
                    setAccountPage(null);
                    setScanOnOpen(true);
                    setAddExpenseOpen(true);
                  }}
                  loadImage={loadBillImage}
                  expenseLabel={(b) => {
                    const exp = b.expenseId ? (everyExpense ?? allExpenses).find((e) => e.id === b.expenseId) : undefined;
                    if (!exp) return null;
                    return (exp.groupId ? groups.find((g) => g.id === exp.groupId)?.name : null) ?? exp.description;
                  }}
                  onOpen={async (b) => {
                    if (b.status === "used") {
                      if (!b.expenseId) return;
                      let exp = (everyExpense ?? allExpenses).find((e) => e.id === b.expenseId);
                      if (!exp) {
                        try {
                          exp = (await client.splits.getExpense(orgId, b.expenseId)).expense;
                        } catch {
                          showError("That expense was deleted or is in another workspace.");
                          return;
                        }
                      }
                      setAccountPage(null);
                      setDetailOverlay(true);
                      setDetailExpense(exp);
                      return;
                    }
                    let imageDataUrl: string | null = null;
                    try {
                      imageDataUrl = await loadBillImage(b.id);
                    } catch {
                      // the split works without the picture
                    }
                    setAccountPage(null);
                    setBillToSplit({ id: b.id, scan: b.scan as ScanResult, imageDataUrl });
                    setAddExpenseOpen(true);
                  }}
                  onDelete={async (b) => {
                    if (!(await askConfirm("Delete this bill?", "The scan and its photo are removed. Expenses already split from it stay.", "Delete"))) return;
                    try {
                      await client.splits.deleteBill(orgId, b.id);
                      await queryClient.invalidateQueries({ queryKey: ["splitBills", orgId] });
                    } catch (err) {
                      showError(errText(err, "Could not delete the bill"));
                    }
                  }}
                />
              )}

              {accountPage === "notifications" && (
                <div className="mb-4">
                  <PushCard client={client} orgId={orgId} onToast={showToast} onError={showError} />
                </div>
              )}
              {accountPage === "notifications" && (
                <NotificationSettings
                  prefs={(notifPrefsQuery.data as NotificationPrefs | undefined) ?? null}
                  loading={notifPrefsQuery.loading}
                  onChange={async (type: NotificationType, on: boolean) => {
                    const key = ["splitNotificationPrefs", orgId] as const;
                    const prev = queryClient.getQueryData<NotificationPrefs>(key);
                    if (prev) queryClient.setQueryData(key, { ...prev, [type]: on });
                    try {
                      await client.splits.setNotificationPreferences(orgId, { [type]: on });
                    } catch (err) {
                      if (prev) queryClient.setQueryData(key, prev);
                      showError(errText(err, "Could not save that setting"));
                    }
                  }}
                />
              )}

              {accountPage === "install" && <InstallSteps platform={installApp.platform} />}
              {accountPage === "email" && (
                <div className="space-y-8">
                  <EmailSettings
                    client={client}
                    current={profileQuery.data?.email ?? null}
                    loading={!profileQuery.data}
                    onToast={showToast}
                    onSaved={() => profileQuery.reload()}
                  />
                  {/* PS-8: Google sits with your email; linking it can add Google's email too. */}
                  <GoogleSettings client={client} onToast={showToast} confirm={askConfirm} onChanged={() => profileQuery.reload()} />
                </div>
              )}
              {accountPage === "phone" && <PhoneSettings client={client} orgId={orgId} onToast={showToast} confirm={askConfirm} />}

              {accountPage === "about" && (
                <div className="space-y-3 text-[17px] text-[var(--sw-fg-2)]">
                  <p className="text-[24px] font-bold text-[var(--sw-fg)]">SplitEco</p>
                  <p>Split expenses with friends and groups. Free and open source.</p>
                  <p>Balances are worked out to the cent, debts can be simplified, and you can export everything as CSV at any time.</p>
                  <p className="flex gap-4 pt-2 text-[15px]">
                    <a href="/privacy" className="font-bold text-[var(--sw-fg)]">Privacy policy</a>
                    <a href="/terms" className="font-bold text-[var(--sw-fg)]">Terms of use</a>
                  </p>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      {/* ── Group sub-pages (phone): People · Balances · Insights ─── */}
      <AnimatePresence>
        {groupPanel && selectedGroup && (
          <motion.div
            key={groupPanel}
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}
            className="fixed inset-0 z-[60] flex flex-col bg-[var(--sw-bg)] text-[var(--sw-fg)]"
            role="dialog"
            aria-label={`${selectedGroup.name}: ${groupPanel}`}
          >
            <header className="flex shrink-0 items-center gap-3 border-b border-[var(--sw-line)] px-4 pb-3 pt-[max(12px,calc(env(safe-area-inset-top)_+_4px))]">
              <button type="button" aria-label="Back" onClick={() => setGroupPanel(null)} className={ROUND_BTN}>
                <BackIcon />
              </button>
              <div className="min-w-0">
                <h2 className="truncate text-[20px] font-bold capitalize">{groupPanel === "people" ? "Members" : groupPanel}</h2>
                <p className="truncate text-[15px] text-[var(--sw-muted)]">{selectedGroup.name}</p>
              </div>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto pb-[calc(env(safe-area-inset-bottom)+24px)]">
              {groupPanel === "people" && (
                <div>
                  <form onSubmit={handleAddMember} className="flex gap-2 border-b border-[var(--sw-line)] px-4 py-4">
                    <input
                      type="text"
                      value={addMemberName}
                      onChange={(e) => setAddMemberName(e.target.value)}
                      placeholder="Add someone by name"
                      aria-label="Name of person to add"
                      className="min-w-0 flex-1 rounded-full border border-[var(--sw-line-strong)] bg-[var(--sw-bg)] px-4 py-2 text-[17px] focus:border-[var(--sw-accent)]"
                    />
                    {canContacts && (
                      <button
                        type="button"
                        aria-label="Pick from contacts"
                        title="Pick from contacts"
                        onClick={() => {
                          void pickContact().then((c) => {
                            if (c) setAddMemberName(c.name);
                          });
                        }}
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--sw-tint)] text-[var(--sw-fg)]"
                      >
                        <BookUser className="h-5 w-5" />
                      </button>
                    )}
                    <button type="submit" disabled={!addMemberName.trim()} className="rounded-full bg-[var(--sw-main)] px-4 text-[17px] font-bold text-[var(--sw-on-main)] disabled:opacity-50">
                      Add
                    </button>
                  </form>
                  {!isPersonalView && (
                    <button
                    type="button"
                    onClick={() => handleCopyInvite(selectedGroup.inviteCode)}
                    className="flex w-full items-center gap-4 border-b border-[var(--sw-line)] px-4 py-3 text-left text-[17px] hover:bg-[var(--sw-bg-2)]"
                  >
                    <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--sw-tint)] text-[var(--sw-fg)]">
                      <UserPlus className="h-6 w-6" />
                    </span>
                    <span className="flex-1">
                      Invite with a link or code
                      <span className="block text-[15px] text-[var(--sw-muted)]">Share a link, or read out the code</span>
                    </span>
                  </button>
                  )}
                  <ul>
                    {selectedGroup.members.map((m) => {
                      const me = m.userId === actorUserId;
                      const placeholder = m.userId.startsWith("frn_");
                      const bal = groupBalances?.members.find((x) => x.userId === m.userId)?.balances.find((b) => b.amountCents !== 0);
                      const balance = (
                        <p className={cn("text-[15px]", !bal ? "text-[var(--sw-muted)]" : bal.amountCents > 0 ? "text-[var(--sw-pos)]" : "text-[var(--sw-neg)]")}>
                          {!bal
                            ? "settled up"
                            : `${bal.amountCents > 0 ? "gets back" : "owes"} ${formatCents(Math.abs(bal.amountCents), bal.currency)}`}
                        </p>
                      );
                      // PS-9: someone who hasn't joined can be matched to a friend, given a number, or sent their link.
                      if (placeholder) {
                        const groupId = selectedGroup.id;
                        return (
                          <li key={m.userId} className="border-b border-[var(--sw-line)]">
                            <UnjoinedPersonRow
                              onPage
                              name={m.displayName}
                              userId={m.userId}
                              detail={balance}
                              friends={allParticipants
                                .filter((p) => p.userId.startsWith("usr_") && p.userId !== actorUserId && !selectedGroup.members.some((x) => x.userId === p.userId))
                                .map((p) => ({ userId: p.userId, displayName: p.displayName }))}
                              onLinkFriend={async (friendUserId) => {
                                await client.splits.linkPersonToFriend(orgId, groupId, m.userId, { friendUserId });
                                await invalidateAll();
                              }}
                              onBindPhone={async (phone) => {
                                const r = await client.splits.bindPersonPhone(orgId, groupId, m.userId, { phone });
                                if (r.status === "joined") await invalidateAll();
                                return r;
                              }}
                              onShareInvite={() => handleInvitePerson(groupId, m.userId, m.displayName)}
                              onRemove={bal ? undefined : () => void handleRemoveMember(groupId, m.userId, m.displayName)}
                            />
                          </li>
                        );
                      }
                      return (
                        <li key={m.userId} className="flex items-center gap-4 border-b border-[var(--sw-line)] px-4 py-3">
                          <TapName userId={m.userId} className="!mx-0 !px-0 rounded-full"><Avatar name={m.displayName} seed={m.userId} size={36} /></TapName>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[17px]">
                              <TapName userId={m.userId}>{me ? `${m.displayName} (you)` : m.displayName}</TapName>
                              {m.role === "admin" && <span className="ml-2 rounded-full bg-[var(--sw-bg-3)] px-2 text-[13px] text-[var(--sw-muted)]">admin</span>}
                            </p>
                            <p className="truncate text-[15px] text-[var(--sw-muted)]">
                              {m.email ?? ""}
                              {upiOf(m.userId) ? ` · UPI ${upiOf(m.userId)}` : ""}
                            </p>
                            {balance}
                          </div>
                          <div className="flex flex-col items-end gap-1 text-[15px]">
                            {!me && !bal && (
                              <button
                                type="button"
                                onClick={() => handleRemoveMember(selectedGroup.id, m.userId, m.displayName)}
                                className="text-[var(--sw-err-fg)]"
                              >
                                Remove
                              </button>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                  <button
                    type="button"
                    onClick={() => handleRemoveMember(selectedGroup.id, actorUserId, "you")}
                    className="mx-4 mt-6 text-[17px] text-[var(--sw-err-fg)]"
                  >
                    Leave this group
                  </button>
                </div>
              )}

              {groupPanel === "balances" && (
                <ul>
                  {(groupBalances?.members ?? []).map((m) => {
                    const b = m.balances.find((x) => x.amountCents !== 0);
                    const lines = (groupBalances?.transfers ?? []).filter(
                      (t) => t.fromUserId === m.userId || t.toUserId === m.userId,
                    );
                    const name = m.userId === actorUserId ? "You" : m.displayName;
                    return (
                      <li key={m.userId} className="border-b border-[var(--sw-line)] px-4 py-4">
                        <div className="flex items-center gap-4">
                          <TapName userId={m.userId} className="!mx-0 !px-0 rounded-full"><Avatar name={m.displayName} seed={m.userId} size={36} /></TapName>
                          <p className="min-w-0 flex-1 text-[17px]">
                            <TapName userId={m.userId}><strong>{name}</strong></TapName>{" "}
                            {!b ? (
                              <span className="text-[var(--sw-muted)]">{name === "You" ? "are" : "is"} settled up</span>
                            ) : b.amountCents > 0 ? (
                              <>
                                {name === "You" ? "get" : "gets"} back{" "}
                                <span className="text-[var(--sw-pos)]">{formatCents(b.amountCents, b.currency)}</span> in total
                              </>
                            ) : (
                              <>
                                {name === "You" ? "owe" : "owes"}{" "}
                                <span className="text-[var(--sw-neg)]">{formatCents(-b.amountCents, b.currency)}</span> in total
                              </>
                            )}
                          </p>
                        </div>
                        {lines.length > 0 && (
                          <ul className="ml-[64px] mt-2 space-y-2 border-l-2 border-[var(--sw-line-strong)] pl-3">
                            {lines.map((t, i) => {
                              const from = t.fromUserId === actorUserId ? "You" : shortName(memberNames.get(t.fromUserId) ?? "Someone");
                              const to = t.toUserId === actorUserId ? "you" : shortName(memberNames.get(t.toUserId) ?? "someone");
                              const involvesMe = t.fromUserId === actorUserId || t.toUserId === actorUserId;
                              return (
                                <li key={i} className="text-[17px] text-[var(--sw-fg-2)]">
                                  {from} {from === "You" ? "owe" : "owes"} {formatCents(t.amountCents, t.currency)} to {to}
                                  {involvesMe && (
                                    <span className="mt-1 flex gap-2">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setSettlePrefill({
                                            groupId: selectedGroup.id,
                                            fromUserId: t.fromUserId,
                                            fromName: t.fromUserId === actorUserId ? "You" : (memberNames.get(t.fromUserId) ?? "Someone"),
                                            toUserId: t.toUserId,
                                            toName: t.toUserId === actorUserId ? "You" : (memberNames.get(t.toUserId) ?? "someone"),
                                            currency: t.currency,
                                            amountCents: t.amountCents,
                                          })
                                        }
                                        className="rounded-full border border-[var(--sw-accent)] px-3 py-1 text-[15px] font-bold text-[var(--sw-accent)]"
                                      >
                                        Settle up
                                      </button>
                                      {t.toUserId === actorUserId && (
                                        <button
                                          type="button"
                                          onClick={() => handleRemind(memberNames.get(t.fromUserId) ?? "there", t.amountCents, t.currency, t.fromUserId, selectedGroup?.id ?? null)}
                                          className="rounded-full border border-[var(--sw-line-strong)] px-3 py-1 text-[15px] font-bold"
                                        >
                                          Remind
                                        </button>
                                      )}
                                    </span>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </li>
                    );
                  })}
                  {selectedGroup.simplifyDebts && (
                    <p className="px-4 py-4 text-[15px] text-[var(--sw-muted)]">
                      Debts in this group are simplified, so balances are combined into the fewest payments.
                    </p>
                  )}
                </ul>
              )}

              {groupPanel === "insights" && (
                <div className="px-4 py-5">
                  <button
                    type="button"
                    onClick={() => openFullInsights({ groupId: selectedGroup.id })}
                    className="mb-2 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[var(--sw-main)] text-[15px] font-bold text-[var(--sw-on-main)]"
                  >
                    <BarChart3 className="h-5 w-5" aria-hidden /> See full insights
                  </button>
                  {(() => {
                    const by = (pick: (e: SplitExpense) => number) => {
                      const m = new Map<string, number>();
                      for (const e of allExpenses) m.set(e.currency, (m.get(e.currency) ?? 0) + pick(e));
                      const list = [...m.entries()].filter(([, v]) => v !== 0).map(([currency, amountCents]) => ({ currency, amountCents }));
                      return list.length ? formatBalancesList(list) : formatCents(0, selectedGroup.defaultCurrency);
                    };
                    const months = new Map<string, number>();
                    for (const e of allExpenses) {
                      if (e.currency !== selectedGroup.defaultCurrency) continue;
                      const k = e.expenseDate.slice(0, 7);
                      months.set(k, (months.get(k) ?? 0) + e.amountCents);
                    }
                    const newestFirst = [...months.entries()].sort((a, b) => b[0].localeCompare(a[0]));
                    const bars = [...newestFirst].reverse().slice(-6);
                    const max = Math.max(1, ...bars.map(([, v]) => v));
                    return (
                      <>
                        {(
                          [
                            ["Total group spending", by((e) => e.amountCents), ""],
                            ["Total you paid for", by((e) => e.payers.find((p) => p.userId === actorUserId)?.paidCents ?? 0), "text-[var(--sw-pos)]"],
                            ["Your total share", by((e) => e.shares.find((x) => x.userId === actorUserId)?.owedCents ?? 0), "text-[var(--sw-neg)]"],
                          ] as const
                        ).map(([label, value, tone]) => (
                          <div key={label} className="border-b border-[var(--sw-line)] py-4 first:pt-0">
                            <p className="text-[15px] text-[var(--sw-muted)]">{label}</p>
                            <p className={cn("text-[28px]", tone)}>{value}</p>
                          </div>
                        ))}
                        <div className="space-y-8 pt-6">
                          <CategoryChart expenses={allExpenses} />
                          {bars.length > 0 && (
                            <div>
                              <p className="mb-3 text-[13px] font-bold uppercase text-[var(--sw-muted)]">Spending by month</p>
                              <div className="flex h-40 items-end gap-2">
                                {bars.map(([k, v]) => (
                                  <div key={k} className="flex flex-1 flex-col items-center gap-1">
                                    <span className="text-[13px] tabular-nums text-[var(--sw-muted)]">{formatCents(v, selectedGroup.defaultCurrency).replace(/\.00$/, "")}</span>
                                    <div className="w-full rounded-t-[4px] bg-[var(--sw-mark)]" style={{ height: `${Math.max(4, (v / max) * 110)}px` }} />
                                    <span className="text-[13px] text-[var(--sw-muted)]">
                                      {new Date(`${k}-01T00:00:00`).toLocaleDateString(undefined, { month: "short" })}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                          {/* The bars show the last six months; older ones are listed. */}
                          {newestFirst.length > 6 && (
                            <div>
                              <p className="mb-2 text-[13px] font-bold uppercase text-[var(--sw-muted)]">Earlier months</p>
                              <ul className="space-y-2">
                                {newestFirst.slice(6).map(([k, cents]) => (
                                  <li key={k} className="flex justify-between text-[17px]">
                                    <span>
                                      {new Date(`${k}-01T00:00:00`).toLocaleDateString(undefined, { month: "long", year: "numeric" })}
                                    </span>
                                    <span className="tabular-nums">{formatCents(cents, selectedGroup.defaultCurrency)}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </div>
                      </>
                    );
                  })()}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <SwModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} title="Keyboard shortcuts" width={360}>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 px-5 py-4 text-[15px]">
          {(
            [
              ["a", "Add an expense"],
              ["s", "Settle up"],
              ["/", "Search"],
              ["g d", "Go to Dashboard"],
              ["g a", "Go to Recent activity"],
              ["g e", "Go to All expenses"],
              ["g r", "Go to Recurring"],
              ["?", "Show or hide this list"],
            ] as const
          ).map(([k, label]) => (
            <React.Fragment key={k}>
              <dt>
                {k.split(" ").map((part) => (
                  <kbd key={part} className="mr-1 rounded-md border border-[var(--sw-line-strong)] bg-[var(--sw-bg-2)] px-1.5 py-0.5 font-mono text-[13px] shadow-[inset_0_-1px_0_#ccc]">
                    {part}
                  </kbd>
                ))}
              </dt>
              <dd>{label}</dd>
            </React.Fragment>
          ))}
        </dl>
      </SwModal>

      <ConfirmHost />

      <AdminAnalyticsSheet
        open={analyticsOpen}
        onClose={() => setAnalyticsOpen(false)}
        load={loadAnalytics}
      />
      <InviteSheet
        group={(groupsQuery.data ?? []).find((x) => x.id === inviteGroupId) ?? null}
        onClose={() => setInviteGroupId(null)}
        onReset={async (gid) => {
          try {
            await client.splits.resetInviteCode(orgId, gid);
            await invalidateAll();
            showToast("New invite link made; the old one no longer works");
          } catch (err) {
            showError(errText(err, "Could not reset the invite link"));
          }
        }}
      />
      <JoinGroupSheet
        open={joinOpen}
        initialCode={joinCode}
        onClose={() => setJoinOpen(false)}
        onPreview={(code) => client.splits.previewInvite(orgId, code)}
        onJoin={joinFromSheet}
        onOpenGroup={(gid) => {
          setJoinOpen(false);
          goGroup(gid);
        }}
      />



      <RecurringSettingsSheet
        rule={recurringRule}
        onClose={() => setRecurringRule(null)}
        onSave={handleRecurring}
        onDelete={handleDeleteRecurring}
      />
      <ImportSplitwiseSheet
        open={importOpen}
        onClose={() => setImportOpen(false)}
        actorName={actorName}
        people={allParticipants.filter((p) => p.userId !== actorUserId)}
        onPreview={async (csv) => (await client.splits.previewSplitwiseImport(orgId, csv)).preview}
        onImport={(args) =>
          // One key per import: a retry after a dropped response replays it instead of importing twice.
          once("importSplitwise", args, (idempotencyKey) => client.splits.importSplitwise(orgId, args, { idempotencyKey }))
        }
        onInvitePerson={handleInvitePerson}
        onLinkFriend={async (groupId, personId, friendUserId) => {
          await client.splits.linkPersonToFriend(orgId, groupId, personId, { friendUserId });
          await invalidateAll();
        }}
        onBindPhone={async (groupId, personId, phone) => {
          const r = await client.splits.bindPersonPhone(orgId, groupId, personId, { phone });
          if (r.status === "joined") await invalidateAll();
          return r;
        }}
        onDone={async (r) => {
          await invalidateAll();
          goGroup(r.group.id);
          if (r.balancesMatch) {
            showToast(`Imported ${r.expensesImported} expenses and ${r.paymentsImported} payments — balances match your file`);
          } else {
            showError(`Imported ${r.expensesImported} expenses, but balances differ from the file. Check the group.`);
          }
        }}
      />

      <FriendSettingsSheet
        friend={friends.find((f) => f.userId === settingsFriendId) ?? null}
        groups={(() => {
          const f = friends.find((x) => x.userId === settingsFriendId);
          return f ? groups.filter((g) => f.sharedGroupIds.includes(g.id)) : [];
        })()}
        groupIcon={(g) => <GroupAvatar type={g.type as SplitGroup["type"]} seed={g.id} size={40} rounded={10} />}
        onClose={() => setSettingsFriendId(null)}
        onOpenGroup={(groupId) => {
          setSettingsFriendId(null);
          goGroup(groupId);
        }}
        onRemove={(f) => {
          void handleRemoveFriend(f.userId, f.displayName).then((removed) => {
            if (removed) setSettingsFriendId(null);
          });
        }}
      />

      <FeedFilterSheet
        open={filterOpen}
        onClose={() => setFilterOpen(false)}
        filter={feedFilter}
        onChange={setFeedFilter}
        people={
          activeTab === "group" && selectedGroup && !isPersonalView
            ? selectedGroup.members.map((m) => ({ userId: m.userId, name: m.userId === actorUserId ? "You" : shortName(m.displayName) }))
            : []
        }
        categories={filterOptions.categories}
        months={filterOptions.months}
      />
      <WhyAmountSheet
        why={why}
        onClose={() => setWhy(null)}
        onOpenExpense={(id) => {
          const e = allExpenses.find((x) => x.id === id);
          setWhy(null);
          if (e) setDetailExpense(e);
        }}
        onOpenPayment={(id) => {
          setWhy(null);
          setOpenPaymentId(id);
        }}
      />
      <GroupSettingsSheet
        group={settingsGroup}
        onClose={() => setSettingsGroup(null)}
        onSave={handleSaveGroup}
        onDelete={handleDeleteGroup}
        onLeave={(groupId) => handleRemoveMember(groupId, actorUserId, "you")}
        {...(settingsGroup
          ? {
              settleBy: settleBy[settingsGroup.id] ?? null,
              onSettleBy: (d: string | null) => saveSettleBy(settingsGroup.id, d),
              actions: (() => {
                const g = settingsGroup;
                const open = () => setSelectedGroupId(g.id);
                const panel = (p: "people" | "balances" | "insights") => () => {
                  open();
                  setGroupPanel(p);
                };
                return [
                  { id: "settle", color: "#b87400", label: "Settle up", icon: <HandCoins className="h-6 w-6" />, onClick: () => { open(); setTimeout(handleSettleUpClick, 0); } },
                  { id: "events", color: "#ec4899", label: "Events", icon: <PartyPopper className="h-6 w-6" />, onClick: () => { open(); setEventsOpen(true); } },
                  { id: "people", color: "#3b82f6", label: "Members", icon: <Users className="h-6 w-6" />, detail: membersDetail(g), onClick: panel("people") },
                  { id: "balances", color: "#3b6fb6", label: "Balances", icon: <Scale className="h-6 w-6" />, onClick: panel("balances") },
                  { id: "insights", color: "#f59e0b", label: "Insights", icon: <BarChart3 className="h-6 w-6" />, onClick: panel("insights") },
                  { id: "invite", color: "#14b8a6", label: "Invite", icon: <UserPlus className="h-6 w-6" />, onClick: () => void handleCopyInvite(g.inviteCode) },
                  { id: "export", color: "#0ea5e9", label: "Export", icon: <Download className="h-6 w-6" />, onClick: () => void handleExportCsv(g.id, "splitwise") },
                ];
              })(),
            }
          : {})}
      />
      <SwModal
        open={!!settleChoices}
        onClose={() => setSettleChoices(null)}
        title={`Settle up · ${settleChoices?.length ?? 0} open balances`}
        width={400}
      >
        <p className="px-5 pb-2 text-[15px] text-[var(--sw-muted)] sm:px-6">
          Pick a balance to record a payment. Largest first.
        </p>
        <ul>
          {(settleChoices ?? []).map((o, i) => {
            const iPay = o.fromUserId === actorUserId;
            const other = iPay ? o.toName : o.fromName;
            const otherId = iPay ? o.toUserId : o.fromUserId;
            return (
              <li key={i}>
                <button
                  type="button"
                  onClick={() => {
                    setSettleChoices(null);
                    setSettlePrefill(o);
                  }}
                  className="flex w-full items-center gap-3 border-t border-[var(--sw-line)] px-5 py-3 text-left hover:bg-[var(--sw-bg-2)] sm:px-6"
                >
                  <Avatar name={other} seed={otherId} size={40} />
                  <span className="min-w-0 flex-1 truncate text-[17px] font-bold">
                    {o.fromUserId !== actorUserId && o.toUserId !== actorUserId ? `${o.fromName} → ${o.toName}` : other}
                  </span>
                  <span className={cn("text-right text-[13px] leading-tight", iPay ? "text-[var(--sw-neg)]" : "text-[var(--sw-pos)]")}>
                    {o.fromUserId !== actorUserId && o.toUserId !== actorUserId ? "owes" : iPay ? "you owe" : "owes you"}
                    <br />
                    <strong className="text-[17px]">{formatCents(o.amountCents, o.currency)}</strong>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </SwModal>

      <NotificationsPage
        open={notifOpen}
        items={(notificationsQuery.data?.notifications ?? []) as AppNotification[]}
        loading={notificationsQuery.loading}
        unread={unreadCount}
        onBack={() => setNotifOpen(false)}
        onMarkAll={() => void markRead({ all: true })}
        onDismiss={(id) => void clearNotifications({ ids: [id] })}
        onClearRead={() => void clearNotifications({ read: true })}
        onSettings={() => {
          setNotifOpen(false);
          goTab("account");
          setAccountPage("notifications");
        }}
        onOpen={(n) => {
          if (!n.readAt) void markRead({ ids: [n.id] });
          setNotifOpen(false);
          // RS-5: an expiry notice is about Account → Bills, not a group.
          if (n.type === "bill_expiring") {
            goTab("account");
            setAccountPage("bills");
            return;
          }
          // AU-4: last month's summary opens Insights.
          if (n.type === "monthly_summary") {
            setInsightsOpen(true);
            return;
          }
          // AU-3: the weekly settle-up nudge has no group; it opens Home.
          if (n.type === "reminder" && !n.groupId) {
            goTab(isPhone ? "friends" : "dashboard");
            return;
          }
          // PQ-3: they say they've paid, and nothing is recorded yet: the answer is on their page.
          if (n.type === "payment_recorded" && !n.settlementId && n.actorUserId && friends.some((f) => f.userId === n.actorUserId)) {
            goFriend(n.actorUserId);
            return;
          }
          if (n.groupId && groups.some((g) => g.id === n.groupId)) goGroup(n.groupId);
          if (n.settlementId) setOpenPaymentId(n.settlementId);
          else if (n.expenseId) {
            const exp = (everyExpense ?? allExpenses).find((e) => e.id === n.expenseId);
            if (exp && exp.groupId) setDetailExpense(exp);
            else void openExpenseById(n.expenseId);
          }
        }}
      />
      <PaymentPage
        pay={openPaymentId ? (settlementsQuery.data ?? []).find((p) => p.id === openPaymentId) ?? null : null}
        me={actorUserId}
        nameOf={(id) => memberNames.get(id) ?? "Someone"}
        groupName={(() => {
          const p = openPaymentId ? (settlementsQuery.data ?? []).find((x) => x.id === openPaymentId) : null;
          return p?.groupId ? (groups.find((g) => g.id === p.groupId)?.name ?? null) : null;
        })()}
        comments={paymentCommentsQuery.data ?? []}
        loadingComments={paymentCommentsQuery.loading}
        onBack={() => setOpenPaymentId(null)}
        onDelete={(id) => void handleDeletePayment(id)}
        onComment={async (id, text) => {
          await once(`paymentComment:${id}`, text, (idempotencyKey) =>
            client.splits.addSettlementComment(orgId, id, { body: text, authorName: actorName }, { idempotencyKey }),
          );
          await queryClient.invalidateQueries({ queryKey: ["splitSettlementComments", orgId, id] });
        }}
      />
      <SettleUpSheet
        prefill={settlePrefill}
        onClose={() => setSettlePrefill(null)}
        onConfirm={handleSettleUp}
        onRequest={(name, cents, cur) => handleRemind(name, cents, cur, settlePrefill?.fromUserId, settlePrefill?.groupId ?? null)}
        receiverUpiId={settlePrefill ? upiOf(settlePrefill.toUserId) : null}
        onSaveReceiverUpi={
          settlePrefill && settlePrefill.toUserId.startsWith("frn_")
            ? async (v) => {
                await saveUpi(settlePrefill.toUserId, v);
                showToast(`Saved ${settlePrefill.toName}'s UPI ID`);
              }
            : null
        }
      />

      <RemindEveryoneSheet
        // Steps aside while a card is being shared, then comes back for the next person.
        open={!!remindGroupId && !shareRequest}
        groupKey={remindGroupId}
        groupName={selectedGroup?.name ?? "this group"}
        owers={owers}
        youOwe={youOwe}
        requests={requestsQuery.data ?? []}
        onClose={() => setRemindGroupId(null)}
        onRemind={remindOne}
        onShare={(o, ask) => setShareRequest({ userId: o.userId, name: o.name, ...ask })}
      />

      <ShareRequestSheet
        target={shareRequest}
        myName={actorName}
        myUpiId={upiOf(actorUserId)}
        onClose={() => setShareRequest(null)}
        loadSums={async (userId) => (await client.splits.paymentRequestSums(orgId, userId)).sums}
        create={async (body) => {
          // Safe to repeat without a key: the server keeps one open request per person and currency.
          const { request } = await client.splits.createPaymentRequest(orgId, body);
          void refreshRequests();
          return request;
        }}
        cancel={async (id) => {
          await client.splits.cancelPaymentRequest(orgId, id);
          await refreshRequests();
        }}
        openRequest={(userId, currency) => (requestsQuery.data ?? []).find((r) => r.personUserId === userId && r.currency === currency) ?? null}
        onSaveUpi={(v) => saveUpi(actorUserId, v)}
        onSent={showToast}
        errorText={(err) => errText(err, "That didn’t work. Try again.")}
      />

      <SwModal
        open={upiPromptOpen}
        onClose={() => setUpiPromptOpen(false)}
        title="Get paid by UPI"
        width={420}
      >
        <form
          id="upi-setup-form"
          className="flex flex-col gap-4 px-5 pt-1 text-[15px] sm:px-6 sm:pb-2"
          onSubmit={async (e) => {
            e.preventDefault();
            const v = upiDraft.trim();
            if (!UPI_ID_RE.test(v)) return setUpiError("Enter a UPI ID like name@okhdfcbank.");
            try {
              await saveUpi(actorUserId, v);
              setUpiPromptOpen(false);
              setUpiError(null);
              showToast("UPI ID saved — friends can now pay you in one tap");
            } catch (err) {
              setUpiError(errText(err, "Could not save your UPI ID"));
            }
          }}
        >
          <p className="text-[var(--sw-muted)]">
            Friends who owe you can pay in one tap: their UPI app opens with your ID and the amount filled in. Only people in your
            groups see it.
          </p>
          <input
            autoFocus
            value={upiDraft}
            onChange={(e) => {
              setUpiDraft(e.target.value);
              setUpiError(null);
            }}
            placeholder="yourname@okhdfcbank"
            aria-label="Your UPI ID"
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            className="h-14 w-full rounded-xl border border-[var(--sw-line-strong)] bg-transparent px-4 text-center text-[17px] outline-none focus:border-[var(--sw-accent)] focus:ring-1 focus:ring-[var(--sw-accent)]"
          />
          {upiError && (
            <p role="alert" className="text-center text-[var(--sw-err-fg)]">
              {upiError}
            </p>
          )}
          <button
            type="submit"
            disabled={!upiDraft.trim()}
            className="h-12 w-full rounded-full bg-[var(--sw-main)] text-[17px] font-bold text-[var(--sw-on-main)] disabled:opacity-40"
          >
            Save
          </button>
          <button type="button" onClick={() => setUpiPromptOpen(false)} className="h-11 w-full text-[15px] font-bold text-[var(--sw-link)]">
            Not now
          </button>
        </form>
      </SwModal>
      <CreateGroupSheet
        me={{ userId: actorUserId, name: actorName }}
        open={createGroupOpen}
        onClose={() => setCreateGroupOpen(false)}
        onSubmit={handleCreateGroup}
        friends={(balancesQuery.data?.friends ?? []).map((f) => ({
          userId: f.userId,
          displayName: f.displayName,
          avatarColor: f.avatarColor,
          rank: f.sharedGroupIds.length * 2 + (f.netBalances.some((b) => b.amountCents !== 0) ? 1 : 0),
        }))}
        onInvitePerson={handleInvitePerson}
      />
      </MotionConfig>
    </div>
    </OpenTargetsContext.Provider>
    </PersonNamesContext.Provider>
    </PersonPhotosContext.Provider>
  );
}

/* ── Splitwise primitives ─────────────────────────────────────────── */


function SideLink({
  active,
  small,
  onClick,
  children,
}: {
  active?: boolean;
  small?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-2 border-l-[5px] px-2 text-left transition-colors",
        small ? "py-[3px] text-[15px]" : "py-1 font-bold",
        active
          ? "border-[var(--sw-accent)] font-bold text-[var(--sw-fg)]"
          : "border-transparent text-[var(--sw-fg-2)] hover:bg-[var(--sw-bg-2)]",
      )}
    >
      {children}
    </button>
  );
}

function SideHeader({ label, onAdd }: { label: string; onAdd: () => void }) {
  return (
    <div className="mt-4 flex items-center justify-between rounded-xl bg-[var(--sw-bg-3)] px-2 py-1 text-[13px] font-bold uppercase text-[var(--sw-muted)]">
      {label}
      <button
        type="button"
        onClick={onAdd}
        className="flex items-center gap-0.5 font-normal normal-case text-[var(--sw-muted)] hover:text-[var(--sw-fg)]"
      >
        <Plus className="h-3 w-3" /> add
      </button>
    </div>
  );
}

function SummaryCell({
  label,
  bordered,
  children,
}: {
  label: string;
  bordered?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("px-2", bordered && "border-x border-[var(--sw-line)]")}>
      <p className="text-[15px] text-[var(--sw-muted)]">{label}</p>
      <p className="text-[17px] font-bold">{children}</p>
    </div>
  );
}

function Avatar({ name, size, seed }: { name: string; size: number; seed: string }) {
  return <PatternAvatar seed={seed} name={name} size={size} />;
}

function GroupAvatar({
  type,
  size,
  rounded = 4,
  playing = false,
}: {
  type: SplitGroup["type"];
  size: number;
  rounded?: number;
  seed?: string;
  playing?: boolean;
}) {
  return <GroupTypeArt type={type} size={size} radius={rounded} playing={playing} />;
}

function DashPerson({
  name,
  userId,
  line,
  tone,
  details = [],
  onClick,
}: {
  name: string;
  userId: string;
  line: string;
  tone: "owe" | "owed";
  details?: string[];
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-3 px-4 py-2 text-left hover:bg-[var(--sw-bg-2)]"
    >
      <Avatar name={name} seed={userId} size={40} />
      <div className="min-w-0">
        <p className="truncate text-[17px] font-bold">{name}</p>
        <p className={cn("text-[15px]", tone === "owe" ? "text-[var(--sw-neg)]" : "text-[var(--sw-pos)]")}>
          {line}
        </p>
        {details.length > 1 &&
          details.map((d) => (
            <p key={d} className="truncate text-[13px] text-[var(--sw-muted)]">
              {d}
            </p>
          ))}
      </div>
    </button>
  );
}

/** The feed's filter button, as a chip in the header row; tinted with a count when something is picked. */
function FilterChip({ count, onClick }: { count: number; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={count > 0 ? `Filter, ${count} on` : "Filter"}
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-[15px] font-bold",
        count > 0 ? "border-[var(--sw-accent)] bg-[var(--sw-tint)] text-[var(--sw-fg)]" : "border-[var(--sw-line-strong)]",
      )}
    >
      <SlidersHorizontal className="h-5 w-5" />
      {count > 0 && count}
    </button>
  );
}

function OverallLine({
  balances,
  filter,
  onFilter,
  noun,
  children,
}: {
  children?: React.ReactNode;
  balances: Array<{ currency: string; amountCents: number }>;
  filter: "all" | "outstanding" | "owe" | "owed";
  onFilter: (f: "all" | "outstanding" | "owe" | "owed") => void;
  noun: "friends" | "groups";
}) {
  const [open, setOpen] = React.useState(false);
  const nonzero = balances.filter((b) => b.amountCents !== 0);
  const options = [
    ["all", `All ${noun}`],
    ["outstanding", "Outstanding balances"],
    ["owe", noun === "friends" ? "Friends you owe" : "Groups where you owe"],
    ["owed", noun === "friends" ? "Friends who owe you" : "Groups that owe you"],
  ] as const;
  return (
    <div className={cn("relative flex items-center justify-between gap-3 px-4", children ? "pb-2 pt-3" : "pb-3 pt-6")}>
      {children ? <div className="min-w-0 flex-1">{children}</div> : <p className="text-[17px] font-bold">
        {nonzero.length === 0 ? (
          <span>You are all settled up!</span>
        ) : (
          // One sentence per direction: "Overall, you are owed ₹50.00 and $110.50".
          (["owed", "owe"] as const)
            .map((dir) => ({ dir, list: nonzero.filter((b) => (dir === "owed" ? b.amountCents > 0 : b.amountCents < 0)) }))
            .filter((g) => g.list.length > 0)
            .map(({ dir, list }) => (
              <span key={dir} className="block">
                Overall, {dir === "owed" ? "you are owed " : "you owe "}
                {list.map((b, i) => (
                  <React.Fragment key={b.currency}>
                    {i > 0 && (i === list.length - 1 ? " and " : ", ")}
                    <span className={dir === "owed" ? "text-[var(--sw-pos)]" : "text-[var(--sw-neg)]"}>
                      {formatCents(Math.abs(b.amountCents), b.currency)}
                    </span>
                  </React.Fragment>
                ))}
              </span>
            ))
        )}
      </p>}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Filter"
        aria-expanded={open}
        className={cn("rounded-full", children ? "p-1.5" : "p-2", filter !== "all" && "bg-[var(--sw-tint)] text-[var(--sw-fg)]")}
      >
        <SlidersHorizontal className={children ? "h-5 w-5" : "h-6 w-6"} />
      </button>
      <AnimatePresence>
        {open && (
          <>
            <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
            <motion.ul
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.12 }}
              className="absolute right-4 top-[calc(100%-4px)] z-40 w-60 overflow-hidden rounded-[12px] border border-[var(--sw-line)] bg-[var(--sw-bg-2)] py-1 shadow-[0_8px_24px_rgba(0,0,0,0.3)]"
            >
              {options.map(([id, label]) => (
                <li key={id}>
                  <button
                    type="button"
                    onClick={() => {
                      onFilter(id);
                      setOpen(false);
                    }}
                    className="flex w-full items-center justify-between px-4 py-2.5 text-left text-[17px] hover:bg-[var(--sw-bg-3)]"
                  >
                    {label}
                    {filter === id && <Check className="h-5 w-5 text-[var(--sw-fg)]" />}
                  </button>
                </li>
              ))}
            </motion.ul>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}

function EmptyTab({
  emoji,
  title,
  body,
  action,
  onAction,
}: {
  emoji: string;
  title: string;
  body: string;
  action: string;
  onAction: () => void;
}) {
  return (
    <div className="px-8 py-14 text-center">
      <div className="text-[48px]">{emoji}</div>
      <p className="mt-2 text-[20px] font-bold">{title}</p>
      <p className="mx-auto mt-1 max-w-xs text-[15px] text-[var(--sw-muted)]">{body}</p>
      <button
        type="button"
        onClick={onAction}
        className="mt-5 rounded-full bg-[var(--sw-main)] px-5 py-2.5 text-[17px] font-bold text-[var(--sw-on-main)]"
      >
        {action}
      </button>
    </div>
  );
}

function AccountSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mt-6">
      <p className="px-1 pb-2 text-[13px] font-bold uppercase tracking-wide text-[var(--sw-muted)]">{title}</p>
      <div className="overflow-hidden rounded-2xl bg-[var(--sw-bg-2)]">{children}</div>
    </div>
  );
}

function IconTile({ color, children }: { color: string; children: React.ReactNode }) {
  return (
    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] bg-[var(--sw-bg-3)] text-[var(--sw-fg)]" data-tint={color}>
      {children}
    </span>
  );
}

function AccountRow({
  icon,
  label,
  detail,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  detail?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex w-full items-center gap-3 pl-3 text-left text-[17px] active:bg-[var(--sw-line)] md:hover:bg-[var(--sw-line)]"
    >
      {icon}
      <span className="flex min-w-0 flex-1 items-center gap-2 border-b border-[var(--sw-line)] py-3 pr-3 group-last:border-0">
        <span className="flex-1 truncate">{label}</span>
        {detail && <span className="max-w-[45%] truncate text-[15px] text-[var(--sw-muted)]">{detail}</span>}
        <ChevronRight className="h-5 w-5 text-[var(--sw-muted)]" />
      </span>
    </button>
  );
}

/** How to install where the browser has no install prompt (iPhone Safari, Firefox…). */
function InstallSteps({ platform }: { platform: "prompt" | "ios" | "manual" }) {
  const steps =
    platform === "ios"
      ? [
          ["Tap the Share button", "The square with an arrow, in Safari's toolbar."],
          ["Choose “Add to Home Screen”", "Scroll the list down if you don't see it."],
          ["Tap Add", "SplitEco appears on your home screen and opens full screen."],
        ]
      : [
          ["Open your browser's menu", "The ⋮ or ⋯ button next to the address bar."],
          ["Choose “Install app” or “Add to Home screen”", "The wording depends on the browser."],
          ["Confirm", "SplitEco opens in its own window from then on."],
        ];
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <img src="/icons/icon-192.png" alt="" className="h-14 w-14 rounded-[14px]" />
        <div>
          <p className="text-[17px] font-bold">SplitEco</p>
          <p className="text-[15px] text-[var(--sw-muted)]">Full screen, on your home screen, no app store.</p>
        </div>
      </div>
      <ol className="overflow-hidden rounded-2xl bg-[var(--sw-bg-2)]">
        {steps.map(([title, body], i) => (
          <li key={title} className="flex gap-3 border-b border-[var(--sw-line)] px-4 py-3 last:border-0">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--sw-main)] text-[13px] font-bold text-[var(--sw-on-main)]">
              {i + 1}
            </span>
            <span>
              <span className="block text-[17px]">{title}</span>
              <span className="block text-[13px] text-[var(--sw-muted)]">{body}</span>
            </span>
          </li>
        ))}
      </ol>
      {platform === "ios" && (
        <p className="text-[13px] text-[var(--sw-muted)]">On iPhone this only works in Safari. In Chrome or another app, open this page in Safari first.</p>
      )}
      {platform !== "ios" && (
        <div className="rounded-2xl bg-[var(--sw-bg-2)] px-4 py-4">
          <p className="text-[17px] font-bold">Android app</p>
          <p className="mt-1 text-[13px] text-[var(--sw-muted)]">
            Prefer a regular app? Download it and open the file. Android may ask you to allow installs from your browser once.
          </p>
          <a
            href={ANDROID_APK_URL}
            className="mt-3 flex h-11 items-center justify-center gap-2 rounded-full bg-[var(--sw-main)] text-[15px] font-bold text-[var(--sw-on-main)]"
          >
            <Download className="h-4 w-4" /> Download for Android
          </a>
        </div>
      )}
    </div>
  );
}

/**
 * Connected apps (HB-3): partner apps signed in with SplitEco — each one is
 * a delegation whose clientId is the partner client. Disconnect revokes it,
 * and with it the app's access and refresh tokens.
 */
function ConnectedAppsPage({ askConfirm }: { askConfirm: (title: string, body: string, confirmLabel: string) => Promise<boolean> }) {
  const { client } = useSession();
  const [list, setList] = React.useState<Delegation[] | null>(null);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [rowError, setRowError] = React.useState<{ id: string; text: string } | null>(null);

  const load = React.useCallback(async () => {
    const r = await wrap(() => client.auth.delegations());
    if (r.ok) {
      setList(r.data.delegations.filter((d) => isPartnerDelegation(d)));
      setLoadError(null);
    } else setLoadError(r.error.message);
  }, [client]);
  React.useEffect(() => {
    void load();
  }, [load]);

  const disconnect = async (d: Delegation, name: string) => {
    if (!(await askConfirm(`Disconnect ${name}?`, `${name} will be signed out of your SplitEco account and lose access to it. You can sign in again from ${name} any time.`, "Disconnect"))) return;
    setBusyId(d.id);
    setRowError(null);
    const r = await wrap(() => client.auth.revokeDelegation(d.id));
    setBusyId(null);
    if (r.ok) setList((l) => (l ?? []).filter((x) => x.id !== d.id));
    else setRowError({ id: d.id, text: r.error.message });
  };

  return (
    <div className="space-y-3">
      <p className="px-1 text-[15px] text-[var(--sw-muted)]">Apps you signed in to with SplitEco.</p>
      {loadError ? (
        <p className="px-1 py-3 text-[15px] text-[var(--sw-err-fg)]">
          {loadError}{" "}
          <button type="button" onClick={() => void load()} className="font-bold text-[var(--sw-fg)]">Retry</button>
        </p>
      ) : list === null ? (
        <SkeletonRows count={2} />
      ) : list.length === 0 ? (
        <p className="px-1 py-3 text-[15px] text-[var(--sw-muted)]">No apps connected yet.</p>
      ) : (
        <ul className="divide-y divide-[var(--sw-line)] border-y border-[var(--sw-line)]">
          {list.map((d) => {
            const name = d.clientName || "An app";
            return (
              <li key={d.id} className="px-1 py-3">
                <div className="flex items-center gap-3">
                  {d.iconUrl ? (
                    <img src={d.iconUrl} alt="" className="h-10 w-10 shrink-0 rounded-xl bg-[var(--sw-bg-2)] object-cover" />
                  ) : (
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--sw-main)] text-[17px] font-bold text-[var(--sw-on-main)]">
                      {name.charAt(0).toUpperCase()}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[17px]">{name}</p>
                    <p className="text-[13px] text-[var(--sw-muted)]">
                      {scopeSummary(d.scopes)} · connected {inSentence(activityTime(d.createdAt))}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busyId === d.id}
                    onClick={() => void disconnect(d, name)}
                    className="shrink-0 text-[15px] font-bold text-[var(--sw-err-fg)] disabled:opacity-40"
                  >
                    Disconnect
                  </button>
                </div>
                {rowError?.id === d.id && <p className="mt-2 text-[13px] text-[var(--sw-err-fg)]">{rowError.text}</p>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** The newest signed APK, published by the Android app workflow as a GitHub Release. */
/** CH-2: the most expenses one request returns (the projects worker's cap). */
const INSIGHTS_LIMIT = 250;

const ANDROID_APK_URL = "https://github.com/marvel-eco/opensplit/releases/latest/download/spliteco.apk";

/**
 * AI connectors: the SplitEco MCP link to copy, the connected assistants
 * (identity delegations) with Disconnect and an allow-writes switch, and
 * one-tap how-tos for Claude, ChatGPT and Gemini CLI.
 */
function AiConnectorsPage() {
  const { client, token, target } = useSession();
  const url = mcpServerUrl(target.name);
  const [copied, setCopied] = React.useState(false);
  const [list, setList] = React.useState<Delegation[] | null>(null);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [rowError, setRowError] = React.useState<{ id: string; text: string } | null>(null);

  const load = React.useCallback(async () => {
    const r = await wrap(() => client.auth.delegations());
    if (r.ok) {
      // Partner apps ("Sign in with SplitEco") live in Connected apps.
      setList(r.data.delegations.filter((d) => !isPartnerDelegation(d)));
      setLoadError(null);
    } else setLoadError(r.error.message);
  }, [client]);
  React.useEffect(() => {
    void load();
  }, [load]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked: the URL is selectable */
    }
  };

  const disconnect = async (d: Delegation) => {
    setBusyId(d.id);
    setRowError(null);
    const api = mcpConnectApi(mcpWorkerOrigin(target.name), token, (u, init) => fetch(u, init));
    const r = await disconnectFlow(
      { mcpDisconnect: api.disconnect, revokeDelegation: (id) => wrap(() => client.auth.revokeDelegation(id)) },
      d.id,
    );
    setBusyId(null);
    if (r.ok) setList((l) => (l ?? []).filter((x) => x.id !== d.id));
    else setRowError({ id: d.id, text: r.message });
  };

  const toggleWrite = async (d: Delegation) => {
    const writing = d.scopes.includes("splits.write");
    const scopes: DelegationScope[] = writing ? d.scopes.filter((s) => s !== "splits.write") : [...d.scopes, "splits.write"];
    setBusyId(d.id);
    setRowError(null);
    const r = await wrap(() => client.auth.updateDelegation(d.id, { scopes }));
    setBusyId(null);
    if (r.ok) setList((l) => (l ?? []).map((x) => (x.id === d.id ? r.data.delegation : x)));
    else setRowError({ id: d.id, text: r.error.message });
  };

  const steps: Array<[string, React.ReactNode]> = [
    ["Claude", <>Settings → Connectors → <b>Add custom connector</b>. Paste the link, then sign in and allow.</>],
    ["ChatGPT", <>Turn on developer mode, then Settings → Connectors → create one with the link.</>],
    [
      "Gemini CLI",
      <>
        Add to <code className="text-[13px]">~/.gemini/settings.json</code>:
        <pre className="mt-2 overflow-x-auto rounded-lg bg-[var(--sw-bg-2)] p-3 text-[13px] leading-snug">
          {JSON.stringify({ mcpServers: { spliteco: { httpUrl: url } } }, null, 2)}
        </pre>
      </>,
    ],
  ];
  const [open, setOpen] = React.useState<string | null>(null);
  const label = "px-1 pb-1 text-[13px] font-bold uppercase tracking-wide text-[var(--sw-muted)]";

  return (
    <div className="space-y-8">
      {/* The one thing to copy */}
      <section>
        <p className="px-1 text-[15px] text-[var(--sw-muted)]">Use SplitEco from Claude, ChatGPT or Gemini.</p>
        <div className="mt-3 flex items-center gap-3 border-y border-[var(--sw-line)] py-3">
          <span className="min-w-0 flex-1 select-all truncate px-1 text-[15px]">{url}</span>
          <button
            type="button"
            onClick={() => void copy()}
            className="flex shrink-0 items-center gap-1.5 rounded-full border border-[var(--sw-accent)] px-4 py-1.5 text-[15px] font-bold text-[var(--sw-accent)]"
          >
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied ? "Copied" : "Copy"}
          </button>
        </div>
      </section>

      {/* What's connected */}
      <section>
        <p className={label}>Connected</p>
        {loadError ? (
          <p className="px-1 py-3 text-[15px] text-[var(--sw-err-fg)]">
            {loadError}{" "}
            <button type="button" onClick={() => void load()} className="font-bold text-[var(--sw-fg)]">Retry</button>
          </p>
        ) : list === null ? (
          <SkeletonRows count={2} />
        ) : list.length === 0 ? (
          <p className="px-1 py-3 text-[15px] text-[var(--sw-muted)]">Nothing yet.</p>
        ) : (
          <ul className="divide-y divide-[var(--sw-line)] border-y border-[var(--sw-line)]">
            {list.map((d) => {
              const writing = d.scopes.includes("splits.write");
              const canWrite = d.grantedScopes.includes("splits.write");
              return (
                <li key={d.id} className="px-1 py-3">
                  <div className="flex items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[17px]">{d.clientName || "An assistant"}</p>
                      <p className="text-[13px] text-[var(--sw-muted)]">
                        {writing ? "Can add expenses" : "View only"} ·{" "}
                        {d.lastUsedAt ? `used ${inSentence(activityTime(d.lastUsedAt))}` : "not used yet"}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busyId === d.id}
                      onClick={() => void disconnect(d)}
                      className="shrink-0 text-[15px] font-bold text-[var(--sw-err-fg)] disabled:opacity-40"
                    >
                      Disconnect
                    </button>
                  </div>
                  {canWrite && (
                    <button
                      type="button"
                      role="switch"
                      aria-checked={writing}
                      disabled={busyId === d.id}
                      onClick={() => void toggleWrite(d)}
                      className="mt-2 flex w-full items-center gap-3 text-left disabled:opacity-60"
                    >
                      <span className="flex-1 text-[15px] text-[var(--sw-muted)]">Allow adding expenses</span>
                      <SwitchKnob on={writing} />
                    </button>
                  )}
                  {rowError?.id === d.id && <p className="mt-2 text-[13px] text-[var(--sw-err-fg)]">{rowError.text}</p>}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* How to add, one tap each */}
      <section>
        <p className={label}>How to add</p>
        <ul className="divide-y divide-[var(--sw-line)] border-y border-[var(--sw-line)]">
          {steps.map(([name, body]) => (
            <li key={name}>
              <button
                type="button"
                aria-expanded={open === name}
                onClick={() => setOpen(open === name ? null : name)}
                className="flex w-full items-center gap-3 px-1 py-3 text-left text-[17px]"
              >
                <span className="flex-1">{name}</span>
                <ChevronDown className={"h-4 w-4 text-[var(--sw-muted)] transition-transform " + (open === name ? "rotate-180" : "")} />
              </button>
              {open === name && <div className="px-1 pb-3 text-[15px] text-[var(--sw-muted)]">{body}</div>}
            </li>
          ))}
        </ul>
      </section>

      <p className="px-1 text-[13px] text-[var(--sw-muted)]">
        Assistants can read your groups and balances. They add expenses only if you allow it, and never move money.
      </p>
    </div>
  );
}

/** Splitwise "Charts": spending by category, from the loaded expenses (main currency only). */
function CategoryChart({ expenses, compact }: { expenses: SplitExpense[]; compact?: boolean }) {
  if (expenses.length === 0)
    return <p className="text-[15px] text-[var(--sw-muted)]">Add expenses to see spending by category.</p>;
  const byCur = new Map<string, number>();
  for (const e of expenses) byCur.set(e.currency, (byCur.get(e.currency) ?? 0) + 1);
  const currency = [...byCur.entries()].sort((a, b) => b[1] - a[1])[0]![0];
  const totals = new Map<string, number>();
  for (const e of expenses) if (e.currency === currency) totals.set(e.category, (totals.get(e.category) ?? 0) + e.amountCents);
  const rows = [...totals.entries()].sort((a, b) => b[1] - a[1]);
  const max = rows[0]?.[1] ?? 1;
  const sum = rows.reduce((a, [, v]) => a + v, 0);
  return (
    <div>
      <p className="mb-2 text-[13px] font-bold uppercase text-[var(--sw-muted)]">Spending by category</p>
      <ul className="space-y-2">
        {rows.map(([cat, cents]) => {
          const meta = CATEGORY_META[cat as keyof typeof CATEGORY_META] ?? CATEGORY_META.general;
          return (
            <li key={cat} className={compact ? "text-[13px]" : "text-[15px]"}>
              <div className="flex items-center justify-between gap-2">
                <span className="truncate">
                  {meta.emoji} {meta.label}
                </span>
                <span className="shrink-0 font-bold">
                  {formatCents(cents, currency)}
                  {!compact && <span className="ml-1 font-normal text-[var(--sw-muted)]">{Math.round((cents / sum) * 100)}%</span>}
                </span>
              </div>
              <div className="mt-1 h-2 overflow-hidden rounded-full bg-[var(--sw-bg-3)]">
                <div className="h-full rounded-full bg-[var(--sw-mark)]" style={{ width: `${Math.max(4, (cents / max) * 100)}%` }} />
              </div>
            </li>
          );
        })}
      </ul>
      {byCur.size > 1 && <p className="mt-2 text-[13px] text-[var(--sw-muted)]">Showing {currency} expenses only.</p>}
    </div>
  );
}

/** Grey placeholder rows shown on first load instead of a misleading empty state. */
function SkeletonRows({ square, count = 3 }: { square?: boolean; count?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="flex animate-pulse items-center gap-4 px-4 py-3 motion-reduce:animate-none">
          <div className={cn("h-12 w-12 shrink-0 bg-[var(--sw-bg-3)]", square ? "rounded-[10px]" : "rounded-full")} />
          <div className="flex-1 space-y-2">
            <div className="h-3.5 w-2/5 rounded bg-[var(--sw-bg-3)]" />
            <div className="h-3 w-1/4 rounded bg-[var(--sw-bg-2)]" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** One thing that happened (OL-18), laid out like an expense on the group page. Every row is the same height. */
function ActivityLine({ row, onOpen }: { row: ActivityRow; onOpen: () => void }) {
  const tone = row.money && { get: "text-[var(--sw-pos)]", owe: "text-[var(--sw-neg)]", plain: "", quiet: "text-[var(--sw-muted)]" }[row.money.tone];
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex h-14 w-full items-center gap-3 px-4 text-left active:bg-[var(--sw-bg-2)] md:hover:bg-[var(--sw-bg-2)]"
    >
      {row.icon.kind === "expense" ? (
        <CategoryTile category={row.icon.category} size={36} />
      ) : (
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--sw-bg-3)] text-[var(--sw-fg-2)]" aria-hidden>
          {row.icon.kind === "payment" ? <Banknote className="h-[18px] w-[18px]" /> : <MessageCircle className="h-[18px] w-[18px]" />}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[16px] font-medium leading-[21px]">{row.title}</span>
        <span className="flex min-w-0 items-center gap-1.5 text-[13px] leading-[18px] text-[var(--sw-muted)]">
          {row.person && <Avatar name={row.person.name} seed={row.person.id} size={16} />}
          <span className="truncate">{row.subtitle}</span>
        </span>
      </span>
      {row.money && (
        <span className="shrink-0 text-right tabular-nums">
          {row.money.label && (
            <span className={cn("block text-[13px] leading-[17px]", row.money.tone === "plain" ? "text-[var(--sw-muted)]" : tone)}>{row.money.label}</span>
          )}
          <span className={cn("block text-[16px] leading-5", row.money.label && "font-bold", tone)}>{formatCents(row.money.cents, row.money.currency)}</span>
        </span>
      )}
    </button>
  );
}

/** Placeholder rows the size of the activity rows, for the first load (OL-12). */
function ActivitySkeleton() {
  return (
    <div role="status" aria-label="Loading activity" className="animate-pulse motion-reduce:animate-none">
      <div className="px-4 pb-1 pt-2.5" aria-hidden>
        <div className="my-[3px] h-3 w-14 rounded bg-[var(--sw-bg-3)]" />
      </div>
      {Array.from({ length: 9 }, (_, i) => (
        <div key={i} className="flex h-14 items-center gap-3 px-4" aria-hidden>
          <div className="h-9 w-9 shrink-0 rounded-full bg-[var(--sw-bg-3)]" />
          <div className="flex-1">
            <div className={cn("h-3.5 rounded bg-[var(--sw-bg-3)]", ["w-3/5", "w-2/5", "w-1/2"][i % 3])} />
            <div className="mt-2 h-2.5 w-1/3 rounded bg-[var(--sw-bg-2)]" />
          </div>
          <div className="h-3.5 w-16 rounded bg-[var(--sw-bg-3)]" />
        </div>
      ))}
    </div>
  );
}

/** "Gijo Eldhose" → "Gijo E." (Splitwise's short form). */
function shortName(full: string): string {
  const parts = full.trim().split(/\s+/);
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1]![0]!.toUpperCase()}.` : full;
}

/** "Wednesday at 1:56 PM" within a week, otherwise "Nov 3 at 1:56 PM" (Splitwise style). */
/** "Today at 9:00" → "today at 9:00", for use mid-sentence. */
function inSentence(label: string): string {
  return /^(Today|Yesterday)\b/.test(label) ? label.charAt(0).toLowerCase() + label.slice(1) : label;
}
function activityTime(iso: string): string {
  const d = new Date(iso);
  const time = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const days = (Date.now() - d.getTime()) / 864e5;
  const label = activityDay(iso);
  if (label === "Today" || label === "Yesterday") return `${label} at ${time}`;
  if (days < 7) return `${d.toLocaleDateString(undefined, { weekday: "long" })} at ${time}`;
  return `${d.toLocaleDateString(undefined, { month: "short", day: "numeric" })} at ${time}`;
}

/** A stable colour per group, so thumbnails and covers are told apart. */
const GROUP_PALETTE = ["#2c7da0", "#2f7d4f", "#7b5ea7", "#c0506e", "#b7791f", "#2f6f8f", "#4f7c3a", "#a14d3a"];
function groupColor(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return GROUP_PALETTE[h % GROUP_PALETTE.length]!;
}

/** "3", or "3 · 2 not joined": what the Members row in group settings says. */
function membersDetail(g: { members: Array<{ userId: string }> }): string {
  const waiting = g.members.filter((m) => m.userId.startsWith("frn_")).length;
  return waiting ? `${g.members.length} · ${waiting} not joined` : String(g.members.length);
}

/** One part of the balance on a person's page: "Asha owes you ₹450 without a group". */
function PairLineItem({ line, name }: { line: PairLine; name: string }) {
  return (
    <li>
      {line.cents > 0 ? `${name} owes you ` : `You owe ${name} `}
      <span className={line.cents > 0 ? "text-[var(--sw-pos)]" : "text-[var(--sw-neg)]"}>{formatCents(Math.abs(line.cents), line.currency)}</span>{" "}
      {pairLineWhere(line)}
    </li>
  );
}
