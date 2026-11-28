import type {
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

  joinInvite(
    orgId: string,
    inviteCode: string,
    opts: RequestOptions = {},
  ): Promise<SplitGroupResponse> {
    return this.transport.request<SplitGroupResponse>(
      {
        method: "POST",
        path: `${this.base(orgId)}/invites/${encodeURIComponent(inviteCode)}/join`,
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
}
