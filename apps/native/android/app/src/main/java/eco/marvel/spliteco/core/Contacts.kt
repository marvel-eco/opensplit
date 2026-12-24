package eco.marvel.spliteco.core

import android.content.Context
import android.provider.ContactsContract.CommonDataKinds.Phone as Row
import java.security.MessageDigest
import java.text.Collator
import kotlinx.serialization.Serializable

object Phone {
    /** A number as +country and digits, or null when it can't be one. The same rule as the server's: a bare ten-digit number is taken as Indian. */
    fun e164(typed: String, country: String = "91"): String? {
        // Contacts can hold invisible marks and odd spaces and dashes.
        var s = typed.filterNot { it.isWhitespace() || it.category == CharCategory.FORMAT || it in "-().\u2010\u2011\u2013" }
        if (s.startsWith("00")) s = "+" + s.drop(2)
        val digits = s.removePrefix("+")
        if (digits.isEmpty() || !digits.all { it in '0'..'9' }) return null
        if (s.startsWith("+")) return s.takeIf { digits.length in 8..15 && digits[0] != '0' }
        if (s.length == 11 && s.startsWith("0")) s = s.drop(1)
        return when { s.length == 10 -> "+$country$s"; s.length == 12 && s.startsWith(country) -> "+$s"; else -> null }
    }
    fun hash(e164: String) = MessageDigest.getInstance("SHA-256").digest(e164.toByteArray()).joinToString("") { "%02x".format(it) }
}

/** Someone from your contacts, by [contact], your own name for them. With a userId they are on SplitEco, or already one of your friends. */
data class ContactPick(val userId: String?, val name: String, val contact: String, val number: String, val avatarUrl: String? = null) { val id get() = userId ?: "$contact|$number" }

/** "Who in my contacts is on SplitEco?" Numbers are scrambled here, and only that reaches the server. */
class FoundContacts(people: List<Person>, matches: List<Match>) {
    data class Person(val name: String, val numbers: List<String>)
    @Serializable data class Match(val hash: String, val userId: String, val displayName: String? = null, val avatarUrl: String? = null)

    val onSplitEco: List<ContactPick>
    val others: List<ContactPick>

    init {
        val found = matches.associateBy { it.hash }; val on = LinkedHashMap<String, ContactPick>(); val off = LinkedHashMap<String, ContactPick>()
        for (p in people) {
            val hit = p.numbers.firstNotNullOfOrNull { n -> found[Phone.hash(n)]?.let { n to it } }
            if (hit != null) on.getOrPut(hit.second.userId) { ContactPick(hit.second.userId, hit.second.displayName?.trim().orEmpty().ifEmpty { p.name }, p.name, hit.first, hit.second.avatarUrl) }
            else p.numbers.firstOrNull()?.let { n -> ContactPick(null, p.name, p.name, n).let { off.putIfAbsent(it.id, it) } }
        }
        val order = Collator.getInstance(); val byName = Comparator<ContactPick> { a, b -> order.compare(a.name, b.name) }
        onSplitEco = on.values.sortedWith(byName); others = off.values.sortedWith(byName)
    }

    companion object {
        const val MOST = 3000
        fun hashes(people: List<Person>) = people.flatMap { it.numbers }.distinct().take(MOST).map(Phone::hash)
        fun read(c: Context): List<Person> {
            val names = LinkedHashMap<Long, String>(); val numbers = HashMap<Long, LinkedHashSet<String>>()
            c.contentResolver.query(Row.CONTENT_URI, arrayOf(Row.CONTACT_ID, Row.DISPLAY_NAME, Row.NUMBER), null, null, null)?.use { q ->
                while (q.moveToNext()) {
                    val name = q.getString(1)?.trim()?.take(80); val n = q.getString(2)?.let { Phone.e164(it) }
                    if (name.isNullOrEmpty() || n == null) continue
                    names[q.getLong(0)] = name; numbers.getOrPut(q.getLong(0)) { LinkedHashSet() } += n
                }
            }
            return names.map { (id, name) -> Person(name, numbers.getValue(id).toList()) }
        }
    }
}
