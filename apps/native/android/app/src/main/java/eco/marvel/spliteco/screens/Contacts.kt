package eco.marvel.spliteco.screens

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.platform.*
import androidx.compose.ui.semantics.*
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.*
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LifecycleResumeEffect
import eco.marvel.spliteco.R
import eco.marvel.spliteco.core.*
import eco.marvel.spliteco.design.*
import kotlinx.coroutines.launch

private enum class Look { Ask, Reading, Refused, Failed, Ready }

/** People from the phone's contacts: those on SplitEco first, everyone else added by name. With [once], one tap picks someone and closes. */
@Composable fun ContactsSheet(close: () -> Unit, once: Boolean = false, has: (ContactPick) -> Boolean = { false }, pick: (ContactPick) -> Unit) = Sheet("From your contacts", close, if (once) null else "Done") { hide ->
    val s = LocalStore.current; val context = LocalContext.current; val scope = rememberCoroutineScope(); val focus = LocalFocusManager.current
    fun allowed() = ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED
    var step by remember { mutableStateOf(if (!allowed()) Look.Ask else if (s.contacts != null) Look.Ready else Look.Reading) }; var text by remember { mutableStateOf("") }
    fun load() { step = Look.Reading; scope.launch { step = try { s.findContacts(); Look.Ready } catch (e: ApiError) { Look.Failed } catch (e: SecurityException) { Look.Refused } } }
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { if (it) load() else step = Look.Refused }
    LaunchedEffect(Unit) { if (step == Look.Reading) load() }
    // Coming back from Settings looks again.
    LifecycleResumeEffect(Unit) { if (step == Look.Refused && allowed()) load(); onPauseOrDispose { } }

    when (step) {
        Look.Ask -> Note("Find friends from your contacts", "SplitEco reads the phone numbers in your contacts, scrambles them on your phone, and sends the scrambled numbers to our server to check who is already on SplitEco. Your contacts are not stored.", "Continue") { ask.launch(Manifest.permission.READ_CONTACTS) }
        Look.Refused -> Note("SplitEco can't see your contacts", "Allow Contacts for SplitEco in Settings, or add people by name instead.", "Open Settings") { context.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null))) }
        Look.Failed -> Note("Couldn't check your contacts", "Check your connection, then try again.", "Try again") { load() }
        Look.Reading -> Column(Modifier.fillMaxWidth().padding(vertical = 72.dp), Arrangement.spacedBy(16.dp), Alignment.CenterHorizontally) { CircularProgressIndicator(color = P.ink); Small("Checking your contacts") }
        Look.Ready -> {
            val q = text.trim(); val digits = q.filter(Char::isDigit)
            fun hit(c: ContactPick) = q.isEmpty() || c.name.contains(q, true) || c.contact.contains(q, true) || (digits.length > 2 && digits in c.number)
            val on = s.contacts?.onSplitEco.orEmpty().filter(::hit); val others = s.contacts?.others.orEmpty().filter(::hit).map(s::known)
            Field(text, { text = it }, "Name or number", Modifier.padding(start = 12.dp, end = 12.dp, bottom = 4.dp), action = ImeAction.Search, done = { focus.clearFocus() })
            CompositionLocalProvider(LocalCell provides P.raised) { LazyColumn(Modifier.fillMaxWidth().fillMaxHeight(), contentPadding = PaddingValues(bottom = 24.dp)) {
                fun people(title: String, list: List<ContactPick>) {
                    if (list.isEmpty()) return
                    item(title) { Heading(title) }
                    cells(list, { "$title ${it.contact}|${it.number}" }) { i, c -> val chosen = has(c)
                        Cell(i, list.size, if (once) Modifier else Modifier.semantics { selected = chosen }, { Haptics.tick(); pick(c); if (once) hide() }, if (once) Role.Button else Role.Checkbox) {
                            Avatar(c.userId ?: c.name, c.name, 38.dp); Two(c.name, if (c.contact == c.name) c.number else "${c.contact} in your contacts"); if (!once) Tick(chosen)
                        }
                    }
                }
                people("On SplitEco", on); people("Other contacts", others)
                if (others.isNotEmpty()) item("how") { Small("They're added by name. You can send them an invite from the group's settings.", Modifier.padding(28.dp, 10.dp), lines = 3) }
                if (on.isEmpty() && others.isEmpty()) item("none") { Body(if (q.isEmpty()) "No contacts with a phone number" else "Nobody matches “$q”", Modifier.fillMaxWidth().padding(28.dp, 48.dp), P.muted, lines = 2, align = TextAlign.Center) }
            } }
        }
    }
}
@Composable private fun Note(title: String, text: String, action: String, run: () -> Unit) = Column(Modifier.fillMaxWidth().padding(start = 28.dp, end = 28.dp, top = 20.dp, bottom = 32.dp), Arrangement.spacedBy(10.dp), Alignment.CenterHorizontally) {
    Disc(R.drawable.ic_group, 72.dp); Text(title, Modifier.padding(top = 8.dp).semantics { heading() }, P.ink, style = MaterialTheme.typography.titleLarge, textAlign = TextAlign.Center)
    Small(text, lines = 8, align = TextAlign.Center); MainButton(action, Modifier.padding(top = 12.dp), onClick = run)
}
