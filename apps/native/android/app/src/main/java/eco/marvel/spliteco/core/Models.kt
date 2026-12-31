package eco.marvel.spliteco.core

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put

// The API's types, as packages/contracts/src/splits.ts and auth.ts have them.
// Only what the app reads; unknown fields are ignored and unknown enum values take the default.

@Serializable enum class GroupType {
    @SerialName("trip") Trip, @SerialName("home") Home, @SerialName("couple") Couple, @SerialName("other") Other, @SerialName("personal") Personal;
    val id get() = name.lowercase()
}
@Serializable enum class Category {
    @SerialName("food") Food, @SerialName("groceries") Groceries, @SerialName("transport") Transport, @SerialName("lodging") Lodging,
    @SerialName("utilities") Utilities, @SerialName("entertainment") Entertainment, @SerialName("general") General;
    val id get() = name.lowercase()
}
@Serializable enum class SplitMethod {
    @SerialName("equal") Equal, @SerialName("exact") Exact, @SerialName("percentage") Percentage, @SerialName("shares") Shares, @SerialName("itemized") Itemized;
    val id get() = name.lowercase()
}

@Serializable data class Money(val currency: String, val amountCents: Long)
@Serializable data class User(val id: String, val email: String? = null, val displayName: String? = null, val avatarUrl: String? = null)
@Serializable data class Member(val userId: String, val displayName: String, val email: String? = null, val avatarUrl: String? = null)
@Serializable data class Group(
    val id: String, val name: String, val type: GroupType = GroupType.Other, val defaultCurrency: String = "INR",
    val simplifyDebts: Boolean = true, val inviteCode: String = "", val createdBy: String = "", val members: List<Member> = emptyList(), val orgId: String = "", val archivedAt: String? = null,
)
@Serializable data class Payer(val userId: String, val paidCents: Long)
@Serializable data class Share(val userId: String, val owedCents: Long, val shareInput: String? = null)
@Serializable data class Expense(
    val id: String, val groupId: String? = null, val description: String, val category: Category = Category.General, val currency: String,
    val amountCents: Long, val splitMethod: SplitMethod = SplitMethod.Equal, val paidByUserId: String, val expenseDate: String,
    val notes: String? = null, val status: String? = null, val createdBy: String = "", val createdAt: String = "",
    val payers: List<Payer> = emptyList(), val shares: List<Share> = emptyList(),
    val eventId: String? = null, val recurringRuleId: String? = null, val receiptUrl: String? = null, val draftState: DraftState? = null, val orgId: String = "", val deletedAt: String? = null,
) {
    val isOpen get() = status == "open"
    /** What you paid less your share: positive is in your favour. */
    fun net(me: String): Long = if (isOpen) 0 else payers.filter { it.userId == me }.sumOf { it.paidCents } - shares.filter { it.userId == me }.sumOf { it.owedCents }
}
@Serializable data class Settlement(
    val id: String, val groupId: String? = null, val fromUserId: String, val toUserId: String, val currency: String,
    val amountCents: Long, val paymentMethod: String = "other", val settledAt: String,
)
@Serializable data class Friend(
    val userId: String, val displayName: String, val email: String? = null, val avatarUrl: String? = null,
    val netBalances: List<Money>? = null, val sharedGroupIds: List<String>? = null,
)
@Serializable data class GroupSummary(val groupId: String, val name: String, val actorBalances: List<Money> = emptyList())
@Serializable data class Balances(val overallBalances: List<Money> = emptyList(), val friends: List<Friend> = emptyList(), val groups: List<GroupSummary> = emptyList(),
    /** Everyone's own sum, over everything you can see. The server says it since saving became instant. */
    val nets: List<Net>? = null)
@Serializable data class Net(val userId: String, val currency: String, val amountCents: Long)
@Serializable data class Transfer(val fromUserId: String, val toUserId: String, val currency: String, val amountCents: Long)
@Serializable data class GroupBalances(val transfers: List<Transfer> = emptyList(), val members: List<Sum> = emptyList(), val simplifyDebts: Boolean = true) { @Serializable data class Sum(val userId: String, val balances: List<Money> = emptyList()) }
@Serializable data class ActivityItem(
    val id: String, val kind: String, val groupId: String? = null, val groupName: String? = null, val expenseId: String? = null,
    val title: String = "", val subtitle: String = "", val currency: String? = null, val amountCents: Long? = null,
    val actorUserId: String = "", val actorName: String = "", val createdAt: String, val expenseTitle: String? = null,
    val category: Category? = null, val myNetCents: Long? = null, val fromUserId: String? = null, val fromName: String? = null,
    val toUserId: String? = null, val toName: String? = null,
)
@Serializable data class Comment(val id: String, val authorUserId: String, val authorName: String, val body: String, val createdAt: String)
@Serializable data class AppNotification(
    val id: String, val type: String = "", val title: String, val body: String = "", val groupId: String? = null, val expenseId: String? = null,
    val actorUserId: String? = null, val actorName: String? = null, val createdAt: String, val readAt: String? = null,
)
@Serializable data class PaymentHandle(val userId: String, val upiId: String)
@Serializable data class Insights(
    val groupId: String? = null, val category: Category? = null, val basis: String = "share", val personId: String? = null, val window: Span = Span(null, null), val currencies: List<String> = emptyList(), val hasPersonal: Boolean = false, val allCount: Int = 0,
    val totalCents: Long, val count: Int, val firstDay: String? = null, val categories: List<CategoryTotal> = emptyList(), val days: List<DayTotal> = emptyList(), val previous: Previous? = null, val groups: List<GroupTotal>? = null, val people: List<PersonTotal>? = null,
) {
    @Serializable data class CategoryTotal(val category: Category = Category.General, val cents: Long, val count: Int = 0)
    @Serializable data class DayTotal(val day: String, val cents: Long, val count: Int = 0)
    @Serializable data class GroupTotal(val groupId: String? = null, val cents: Long, val count: Int = 0)
    @Serializable data class PersonTotal(val userId: String, val cents: Long, val count: Int = 0)
    @Serializable data class Previous(val start: String = "", val end: String = "", val totalCents: Long)
}

/** Unlike the rest, this one is sent: nulls that mean "none" are written out (see [body]). */
@Serializable data class Participant(val userId: String, val exactCents: Long? = null, val percentage: Double? = null, val shares: Double? = null)
@Serializable data class ExpenseBody(
    val groupId: String?, val description: String, val category: Category, val currency: String, val amountCents: Long, val splitMethod: SplitMethod, val paidByUserId: String,
    val payers: List<Payer>? = null, val participants: List<Participant>, val expenseDate: String, val notes: String? = null, val eventId: String? = null, val receiptUrl: String? = null,
    val status: String = "finalized", val draftState: DraftState? = null,
) {
    /** An edit leaves the group out, so the expense stays where it is. A new one brings its own [id]. */
    fun body(withGroup: Boolean = true, id: String? = null): JsonObject = buildJsonObject {
        if (id != null) put("id", id)
        json.encodeToJsonElement(serializer(), this@ExpenseBody).jsonObject.forEach { (k, v) -> if (k != "groupId") put(k, v) }
        if (withGroup) put("groupId", groupId?.let(::JsonPrimitive) ?: JsonNull)
        put("status", status)
        if (notes == null) put("notes", JsonNull)
        if (eventId == null) put("eventId", JsonNull)
        if (draftState == null) put("draftState", JsonNull) else put("draftState", drafts.encodeToJsonElement(DraftState.serializer(), draftState))
    }
}
/** Drafts and scans are read by the website too, so every field is written, defaults included. */
val drafts = Json { encodeDefaults = true; explicitNulls = false }

@Serializable data class Budget(val category: String, val currency: String, val limitCents: Long)
@Serializable data class RecurringRule(val id: String, val groupId: String? = null, val description: String, val currency: String = "INR", val amountCents: Long = 0, val cadence: String, val nextRunDate: String, val active: Boolean = true)
@Serializable data class GroupEvent(val id: String, val name: String, val emoji: String = "", val startDate: String = "", val endDate: String? = null, val expenseCount: Int = 0)
@Serializable data class Bill(
    val id: String, val kind: String = "", val status: String = "", val merchant: String? = null, val totalCents: Long? = null, val currency: String? = null,
    val summary: String = "", val expenseId: String? = null, val createdAt: String = "", val scan: Scan,
)
/** What the server read from a photo. */
@Serializable data class Scan(val kind: String, val confidence: Double = 0.0, val receipt: Receipt? = null, val odometer: Odometer? = null, val summary: String = "") {
    @Serializable data class Item(val name: String, val quantity: Double = 1.0, val unitCents: Long? = null, val totalCents: Long)
    @Serializable data class Receipt(
        val merchant: String? = null, val date: String? = null, val currency: String? = null, val items: List<Item> = emptyList(), val subtotalCents: Long? = null, val taxCents: Long? = null, val taxLabel: String? = null,
        val serviceCents: Long? = null, val discountCents: Long? = null, val tipCents: Long? = null, val totalCents: Long? = null, val category: Category? = null,
    )
    @Serializable data class Trip(val label: String? = null, val value: Double = 0.0)
    @Serializable data class Odometer(val reading: Double? = null, val unit: String = "km", val trips: List<Trip>? = null)
}
@Serializable data class Invite(val group: G, val alreadyMember: Boolean = false, val claimable: List<Who> = emptyList(), val person: Who? = null, val used: Boolean? = null) {
    @Serializable data class G(val id: String, val name: String, val type: GroupType = GroupType.Other, val memberCount: Int = 0)
    @Serializable data class Who(val userId: String, val displayName: String, val invitedBy: String? = null)
}
@Serializable data class ImportPreview(val members: List<String> = emptyList(), val expenseCount: Int = 0, val paymentCount: Int = 0, val warnings: List<String> = emptyList())

// Envelopes
@Serializable data class BudgetsR(val budgets: List<Budget>)
@Serializable data class RulesR(val rules: List<RecurringRule>)
@Serializable data class EventsR(val events: List<GroupEvent>)
@Serializable data class EventR(val event: GroupEvent)
@Serializable data class BillsR(val bills: List<Bill>)
@Serializable data class BillR(val bill: Id) { @Serializable data class Id(val id: String) }
@Serializable data class ScanR(val scan: Scan)
@Serializable data class InviteR(val invite: Code) { @Serializable data class Code(val code: String) }
@Serializable data class PreviewR(val preview: ImportPreview)
@Serializable data class GivenR(val status: String, val phone: String? = null)
@Serializable data class ImportedR(val group: Group, val expensesImported: Int = 0)
@Serializable data class ProfileR(val user: User)
@Serializable data class OrgsR(val organizations: List<Org>) { @Serializable data class Org(val id: String) }
@Serializable data class GroupsR(val groups: List<Group>)
@Serializable data class GroupR(val group: Group)
@Serializable data class ExpensesR(val expenses: List<Expense>)
@Serializable data class ExpenseR(val expense: Expense)
@Serializable data class SettlementsR(val settlements: List<Settlement>)
@Serializable data class ActivityR(val items: List<ActivityItem>)
@Serializable data class FriendR(val friend: Friend)
@Serializable data class MatchesR(val matches: List<FoundContacts.Match>)
@Serializable data class FriendsR(val friends: List<Friend>)
@Serializable data class HandlesR(val handles: List<PaymentHandle>)
@Serializable data class NotesR(val notifications: List<AppNotification>, val unreadCount: Int = 0)
@Serializable data class CommentsR(val comments: List<Comment>)
@Serializable data class CommentR(val comment: Comment)
@Serializable data class InsightsR(val insights: Insights)
@Serializable data class PrefsR(val preferences: Map<String, Boolean>)
@Serializable data class SentR(val sent: Boolean = false)
@Serializable data class StartR(val challengeId: String, val delivery: Delivery) { @Serializable data class Delivery(val emailHint: String = "", val code: String? = null) }
@Serializable data class TokenR(val token: String)
@Serializable class Nothing_
