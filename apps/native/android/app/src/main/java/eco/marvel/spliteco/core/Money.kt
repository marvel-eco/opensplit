package eco.marvel.spliteco.core

import java.text.NumberFormat
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Currency as JCurrency
import java.util.Locale
import kotlin.math.abs

object Currency {
    val all = listOf("INR", "USD", "EUR", "GBP", "CAD", "AUD", "SGD", "AED")
    fun symbol(code: String) = mapOf("INR" to "₹", "USD" to "$", "EUR" to "€", "GBP" to "£", "CAD" to "CA$", "AUD" to "A$", "SGD" to "S$")[code] ?: "$code "
    /** Your saved choice, else the phone's region when we support it, else rupees. */
    var preferred: String
        get() = Prefs.currency?.takeIf { it in all }
            ?: runCatching { JCurrency.getInstance(Locale.getDefault()).currencyCode }.getOrNull()?.takeIf { it in all } ?: "INR"
        set(v) { Prefs.currency = v }
}

private fun format(cents: Long, currency: String, digits: Int): String {
    // Rupees group as lakhs wherever the phone is from.
    val f = NumberFormat.getNumberInstance(if (currency == "INR") Locale.forLanguageTag("en-IN") else Locale.getDefault())
    f.minimumFractionDigits = digits; f.maximumFractionDigits = digits
    return Currency.symbol(currency) + f.format(java.math.BigDecimal(abs(cents)).movePointLeft(2))
}
/** Cents as money: "₹1,234.50". The sign is dropped; words and colour say which way it goes. */
fun Long.money(currency: String) = format(this, currency, 2)
/** Whole units, for figures you read at a glance. */
fun Long.moneyWhole(currency: String) = format(this, currency, 0)
/** Exactly what is owed or paid: paise whenever there are some. */
fun Long.moneyExact(currency: String) = format(this, currency, if (abs(this) % 100 == 0L) 0 else 2)
/** The server's sentences write amounts plainly ("₹15000.00"); this groups the digits and drops empty paise. */
val String.tidyAmounts get() = Regex("([₹$€£])(\\d+)\\.(\\d\\d)\\b").replace(this) { m ->
    val (sign, whole, part) = m.destructured
    (whole.toLong() * 100 + part.toLong()).moneyExact(Currency.all.firstOrNull { Currency.symbol(it) == sign } ?: "INR")
}
/** For tight places: whole units, and paise only when there are some. */
fun Long.moneyShort(currency: String) = format(this, currency, if (abs(this) % 100 == 0L || abs(this) >= 100_000) 0 else 2)

/** The one to lead with: your own currency when it has a balance, else the largest. */
val List<Money>.lead: Money? get() = filter { it.amountCents != 0L }.let { live -> live.firstOrNull { it.currency == Currency.preferred } ?: live.maxByOrNull { abs(it.amountCents) } }

object Day {
    fun date(iso: String): LocalDate = runCatching {
        if (iso.length > 10) Instant.parse(iso).atZone(ZoneId.systemDefault()).toLocalDate() else LocalDate.parse(iso)
    }.getOrElse { runCatching { LocalDate.parse(iso.take(10)) }.getOrDefault(LocalDate.now()) }
    /** "Tue 22 Dec", for day headings. */
    fun heading(d: LocalDate) = label(d).let { if (it == "Today" || it == "Yesterday") it else d.format(DateTimeFormatter.ofPattern("EEE ")) + it }
    fun label(d: LocalDate): String {
        val today = LocalDate.now()
        return when {
            d == today -> "Today"
            d == today.minusDays(1) -> "Yesterday"
            else -> d.format(DateTimeFormatter.ofPattern(if (d.year == today.year) "d MMM" else "d MMM yyyy"))
        }
    }
}

object Cadence {
    val all = listOf("weekly" to "Weekly", "biweekly" to "Every 2 weeks", "monthly" to "Monthly", "yearly" to "Yearly")
    fun label(id: String) = all.firstOrNull { it.first == id }?.second ?: id.replaceFirstChar(Char::uppercase)
    fun next(d: LocalDate, id: String): LocalDate = when (id) { "weekly" -> d.plusWeeks(1); "biweekly" -> d.plusWeeks(2); "yearly" -> d.plusYears(1); else -> d.plusMonths(1) }
}
