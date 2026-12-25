package eco.marvel.spliteco

import eco.marvel.spliteco.core.*
import org.junit.Assert.*
import org.junit.Test

/** The same cases as the web's phone-countries.test.ts. */
class PhoneNumberTest {
    @Test fun `typed numbers become international ones`() {
        for ((iso, typed, want) in listOf(
            Triple("IN", "98765 43210", "+919876543210"), Triple("IN", "098765-43210", "+919876543210"), Triple("IN", "919876543210", "+919876543210"),
            Triple("AE", "050 123 4567", "+971501234567"), Triple("SG", "9123 4567", "+6591234567"), Triple("GB", "07700 900123", "+447700900123"),
            Triple("US", "(415) 555-0100", "+14155550100"), Triple("IN", "+44 7700 900123", "+447700900123"), Triple("IN", "0044 7700 900123", "+447700900123"),
        )) assertEquals("$iso $typed", want, Country.e164(iso, typed))
        for ((iso, typed) in listOf("IN" to "98765", "IN" to "98765432101", "IN" to "", "IN" to "abc", "SG" to "123", "IN" to "+91")) assertNull("$iso $typed", Country.e164(iso, typed))
    }
    @Test fun `a pasted code moves into the country`() {
        assertEquals("IN" to "9876543210", Country.split("+91 98765 43210", "GB")); assertEquals("AE" to "501234567", Country.split("+971501234567", "IN"))
        assertEquals("US" to "4155550100", Country.split("+14155550100", "US"))
        for (alone in listOf("98765 43210", "+91", "+35799123456")) assertNull(alone, Country.split(alone, "IN"))
    }
    @Test fun `numbers, names and flags read well`() {
        assertEquals("+91 98765 43210", Country.pretty("+919876543210")); assertEquals("+971 501234567", Country.pretty("+971501234567"))
        assertEquals("\uD83C\uDDEE\uD83C\uDDF3", Country.of("IN").flag); assertEquals(Country("AE", "United Arab Emirates", "971"), Country.of("AE"))
        assertEquals(31, Country.all.map { it.iso }.toSet().size)
    }
    @Test fun `Firebase's reasons are said plainly`() {
        assertEquals("That code isn't right. Check the text and try again.", PhoneCodes.words("ERROR_INVALID_VERIFICATION_CODE").message)
        assertEquals("You're offline. Check your connection and try again.", PhoneCodes.words(null, offline = true).message)
        assertTrue("ERROR" !in PhoneCodes.words("ERROR_APP_NOT_AUTHORIZED").message)
    }
}
