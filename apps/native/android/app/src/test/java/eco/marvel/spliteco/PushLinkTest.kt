package eco.marvel.spliteco

import eco.marvel.spliteco.core.Opened
import eco.marvel.spliteco.core.PushLink
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** The paths `notificationUrl` makes in apps/projects-worker. */
class PushLinkTest {
    @Test fun opensWhatItIsAbout() {
        assertEquals(PushLink("spg_1", "exp_2"), PushLink.of("/orgs?group=spg_1&expense=exp_2"))
        assertEquals(PushLink("spg_1"), PushLink.of("/orgs?group=spg_1"))
        assertEquals(PushLink(insights = true), PushLink.of("/orgs?insights=1"))
        assertEquals(PushLink(), PushLink.of("/orgs"))
        assertEquals(PushLink(expense = "exp_2"), PushLink.of("/orgs?expense=exp_2"))
        assertEquals(PushLink(friend = "frn_dev"), PushLink.of("/orgs?friend=frn_dev"))
    }
    @Test fun linksToTheWebsite() {
        assertEquals(Opened.Invite("ab12cd"), Opened.of("https://spliteco.app/join?code=ab12cd")); assertEquals(Opened.Invite("ab12cd"), Opened.of("spliteco://join?code=AB12-CD"))
        assertEquals(Opened.Page(PushLink("spg_1", "exp_2")), Opened.of("https://spliteco.app/orgs?group=spg_1&expense=exp_2")); assertEquals(Opened.Page(PushLink(expense = "exp_2")), Opened.of("https://spliteco.app/orgs/?expense=exp_2#top"))
        listOf("https://spliteco.app/orgs", "https://spliteco.app/", "https://spliteco.app/pay/abc", "https://spliteco.app/join", "https://example.com/join?code=ab12cd", "http://spliteco.app/join?code=ab12cd", "spliteco://share", "not a link").forEach { assertNull(it, Opened.of(it)) }
    }
    @Test fun ignoresAnythingElse() {
        assertEquals(PushLink(), PushLink.of(""))
        assertEquals(PushLink(), PushLink.of("/orgs?group=..%2F..%2Fauth"))
        assertEquals(PushLink("spg_1"), PushLink.of("/orgs?group=spg_1&expense=a%2Fb"))
        assertEquals(PushLink(), PushLink.of("/orgs?group=%zz"))
    }
}
