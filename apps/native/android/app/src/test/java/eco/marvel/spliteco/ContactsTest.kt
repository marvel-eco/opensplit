package eco.marvel.spliteco

import eco.marvel.spliteco.core.*
import org.junit.Assert.*
import org.junit.Test

class ContactsTest {
    @Test fun `numbers follow the server's rule`() {
        assertEquals("+919876543210", Phone.e164("98765 43210"))
        assertEquals("+919876543210", Phone.e164("\u202a098765\u00a043210\u202c"))
        assertEquals("+919876543210", Phone.e164("919876543210"))
        assertEquals("+442079460958", Phone.e164("0044 (20) 7946-0958"))
        assertEquals("+14155550100", Phone.e164("+1 (415) 555-0100"))
        for (bad in listOf("", "+", "112", "+0123456789", "98765x43210", "+1234567")) assertNull(bad, Phone.e164(bad))
    }
    @Test fun `the scramble is plain SHA-256`() = assertEquals("f3a47ce5ce3d4ca8ad15225a245b2759022f79489f5c62719b8c9490f7aab90e", Phone.hash("+919876543210"))
    @Test fun `people on SplitEco come out once, with their own name`() {
        val a = "+919876543210"; val b = "+919876543211"
        val people = listOf(FoundContacts.Person("Mum", listOf("+911111111111", a)), FoundContacts.Person("Mum work", listOf(a)), FoundContacts.Person("Zed", listOf(b)), FoundContacts.Person("Ali", listOf(b)))
        val f = FoundContacts(people, listOf(FoundContacts.Match(Phone.hash(a), "usr_1", "Leela")))
        assertEquals(listOf("Leela"), f.onSplitEco.map { it.name }); assertEquals("Mum", f.onSplitEco[0].contact)
        assertEquals(listOf("Ali", "Zed"), f.others.map { it.name }); assertEquals(3, FoundContacts.hashes(people).size)
    }
    @Test fun `a blank name falls back to yours`() = assertEquals("Mum", FoundContacts(listOf(FoundContacts.Person("Mum", listOf("+919876543210"))), listOf(FoundContacts.Match(Phone.hash("+919876543210"), "usr_1", " "))).onSplitEco[0].name)
}
