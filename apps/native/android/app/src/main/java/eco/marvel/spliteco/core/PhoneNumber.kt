package eco.marvel.spliteco.core

/** Countries for the number you sign in with, and how what you type becomes +country and digits. The web's `phone-countries.ts`, with the same answers. */
data class Country(val iso: String, val name: String, val dial: String) {
    val flag get() = iso.map { String(Character.toChars(0x1F1A5 + it.code)) }.joinToString("")

    companion object {
        // India first: UPI is the app's home ground, and a phone's language says little about its SIM.
        val all = """IN India 91|AU Australia 61|BH Bahrain 973|BD Bangladesh 880|CA Canada 1|FR France 33|DE Germany 49|HK Hong Kong 852|ID Indonesia 62|IE Ireland 353|IT Italy 39|JP Japan 81|KW Kuwait 965|MY Malaysia 60|NP Nepal 977|NL Netherlands 31|NZ New Zealand 64|OM Oman 968|PH Philippines 63|QA Qatar 974|SA Saudi Arabia 966|SG Singapore 65|ZA South Africa 27|ES Spain 34|LK Sri Lanka 94|SE Sweden 46|CH Switzerland 41|TH Thailand 66|AE United Arab Emirates 971|GB United Kingdom 44|US United States 1"""
            .split('|').map { Country(it.substringBefore(' '), it.substringAfter(' ').substringBeforeLast(' '), it.substringAfterLast(' ')) }
        fun of(iso: String) = all.find { it.iso == iso } ?: all[0]

        private fun strip(s: String): String {
            val t = s.filterNot { it.isWhitespace() || it.category == CharCategory.FORMAT || it in "-().\u2010\u2011\u2013" }
            return if (t.startsWith("00")) "+" + t.drop(2) else t
        }
        /** Null while it can't be a number. One typed with its own +code wins over the chosen country. */
        fun e164(iso: String, typed: String): String? {
            val s = strip(typed)
            if (s.startsWith("+")) return s.takeIf { Regex("\\+[1-9][0-9]{7,14}").matches(it) }
            if (s.isEmpty() || !s.all { it in '0'..'9' }) return null
            val dial = of(iso).dial; var n = s.removePrefix("0")
            if (dial == "91" || dial == "1") {
                if (n.length == 10 + dial.length && n.startsWith(dial)) n = n.drop(dial.length)
                if (n.length != 10) return null
            }
            return "+$dial$n".takeIf { n.length >= 6 && it.length <= 16 }
        }
        /** A pasted or filled-in "+91 98765 43210", as its country and the rest. */
        fun split(typed: String, current: String): Pair<String, String>? {
            val s = strip(typed)
            if (!Regex("\\+[0-9]{8,}").matches(s)) return null
            val hits = all.filter { s.startsWith("+" + it.dial) }.sortedByDescending { it.dial.length }
            val best = hits.find { it.iso == current && it.dial == hits[0].dial } ?: hits.firstOrNull() ?: return null
            return best.iso to s.drop(best.dial.length + 1)
        }
        /** Your own number in full, so you can spot a typo. */
        fun pretty(e164: String): String {
            Regex("\\+91([0-9]{5})([0-9]{5})").matchEntire(e164)?.let { return "+91 ${it.groupValues[1]} ${it.groupValues[2]}" }
            val c = all.filter { e164.startsWith("+" + it.dial) }.maxByOrNull { it.dial.length } ?: return e164
            return "+${c.dial} ${e164.drop(c.dial.length + 1)}"
        }
    }
}
