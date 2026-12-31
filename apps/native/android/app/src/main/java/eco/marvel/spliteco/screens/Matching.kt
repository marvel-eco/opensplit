package eco.marvel.spliteco.screens

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.provider.ContactsContract.CommonDataKinds.Phone as PhoneRow
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.*
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.*
import eco.marvel.spliteco.R
import eco.marvel.spliteco.core.*
import eco.marvel.spliteco.design.*

/** In the group by name only, with no account behind them. */
val Group.unjoined get() = members.filter { !it.userId.startsWith("usr_") }

/** The step after a Splitwise import, for the people in it who aren't on SplitEco yet. Going back skips it: each of them has the same choices in the group's settings. */
@Composable fun MatchingPage(id: String) {
    val s = LocalStore.current; val nav = LocalNav.current
    // As they were when the page opened: someone who has joined since keeps their line, and says so.
    val people = remember { s.group(id)?.unjoined.orEmpty() }
    Page("Who are they?", grouped = true, pulls = false, footer = { MainButton("Done") { nav.back() } }) {
        item { Heading("Not on SplitEco yet") }
        cells(people, { it.userId }) { i, m -> Cell(i, people.size) { UnjoinedPerson(m.userId, m.displayName, id, Modifier.weight(1f)) } }
        item { Small("Match someone to a friend, or give them a number: whoever signs up or verifies that number becomes them here, with everything they paid and owe. Or send them their own invite link.\n\nYou can also do this later, in the group's settings.", Modifier.padding(28.dp, 10.dp), lines = 12) }
    }
}

/** Someone with no account: who they are on SplitEco, a number they will join with, or their own invite link. */
@OptIn(ExperimentalLayoutApi::class)
@Composable fun UnjoinedPerson(id: String, name: String, group: String, modifier: Modifier = Modifier, end: @Composable () -> Unit = {}) {
    val s = LocalStore.current; val context = LocalContext.current
    var status by rememberSaveable { mutableStateOf("Not joined yet") }; var joined by rememberSaveable { mutableStateOf(false) }; var busy by remember { mutableStateOf(false) }
    var menu by remember { mutableStateOf("") }; var typing by remember { mutableStateOf(false) }; var chosen by remember { mutableStateOf<Friend?>(null) }
    // Friends with an account who aren't in the group already.
    val inside = s.group(group)?.members.orEmpty().map { it.userId }; val friends = s.people.filter { it.userId.startsWith("usr_") && it.userId !in inside }.sortedBy { it.displayName.lowercase() }
    fun work(run: suspend () -> Unit) { busy = true; s.attempt { try { run(); Haptics.success() } finally { busy = false } } }
    fun bind(e164: String) = work { val r = s.givePhone(id, e164, group); joined = r.status == "joined"; status = if (joined) "Joined: they already use SplitEco with that number" else "Joins when ${r.phone ?: "that number"} signs up or verifies it" }
    // The phone's own contact list hands over the one number you tap, so SplitEco needs no access to your contacts.
    val contact = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        val uri = r.data?.data?.takeIf { r.resultCode == Activity.RESULT_OK } ?: return@rememberLauncherForActivityResult
        val typed = runCatching { context.contentResolver.query(uri, arrayOf(PhoneRow.NUMBER), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null } }.getOrNull()
        val e164 = typed?.let { Phone.e164(it) }; if (e164 == null) s.say(WRONG) else bind(e164)
    }
    Column(modifier) {
        Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
            Avatar(id, name, 38.dp)
            Column(Modifier.weight(1f).semantics(mergeDescendants = true) {}) { Body(name); Small(status, color = if (joined) P.owed else P.muted, lines = 3) }
            if (joined) Glyph(R.drawable.ic_check, tint = P.owed) else end()
        }
        if (!joined) FlowRow(Modifier.padding(start = 50.dp), Arrangement.spacedBy(8.dp)) {
            if (friends.isNotEmpty()) Box { Chip("Friend") { if (!busy) menu = "friend" }; Menu(menu == "friend", { menu = "" }) { friends.forEach { f -> MenuRow(f.displayName) { menu = ""; chosen = f } } } }
            Box { Chip("Number") { if (!busy) menu = "number" }
                Menu(menu == "number", { menu = "" }) {
                    MenuRow("Choose from contacts", R.drawable.ic_person_add) { menu = ""; try { contact.launch(Intent(Intent.ACTION_PICK, PhoneRow.CONTENT_URI)) } catch (_: ActivityNotFoundException) { typing = true } }
                    MenuRow("Type a number", R.drawable.ic_edit) { menu = ""; typing = true }
                } }
            Chip("Invite link") { if (!busy) s.attempt { share(context, "Join as $name on SplitEco: ${s.personalInvite(id, group)}") } }
        }
    }
    if (typing) Ask("$name's mobile number", { typing = false }, "Save", "They join as $name when they sign up or verify it.", start = "", hint = "98765 43210", type = KeyboardType.Phone) { t -> val e164 = Phone.e164(t); if (e164 == null) WRONG else { bind(e164); null } }
    chosen?.let { f -> Ask("Match $name to ${f.displayName}?", { chosen = null }, "Match them", "Everything $name paid and owes in this group becomes ${f.displayName}'s. You can't undo this.") { work { s.match(id, f.userId, group); joined = true; status = "Joined as ${f.displayName}" }; null } }
}
private const val WRONG = "Enter a mobile number, like 98765 43210 or +44 7700 900123."
