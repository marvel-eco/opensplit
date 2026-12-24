"use client";

import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { BookUser, Check, Loader2, Search, UserPlus, X } from "lucide-react";
import type { SplitGroup } from "@saas/contracts/splits";
import { maskPhone } from "@saas/contracts/splits";
import type { ContactsResult } from "@/lib/contacts";
import { cn } from "@/lib/cn";
import { GroupTypeArt } from "./group-type-art";
import { PatternAvatar, PersonIcon, ROUND_BTN } from "./kit";

export interface PickablePerson {
  userId: string;
  displayName: string;
  avatarColor: string;
}

type ContactsState = { status: "idle" } | { status: "loading" } | { status: "denied" } | { status: "error" } | { status: "ready"; result: ContactsResult };

/**
 * "With you and:" in Add expense (epic mobile-apps, MB-13). A full sheet
 * instead of a dropdown:
 * - search across everything;
 * - "Just me" and groups at the top (a group is picked at once, as before);
 * - your people with tick circles, picked ones shown as chips above the list;
 * - in the phone app, your contacts: those already on SplitEco, and the rest,
 *   added as new people by name;
 * - a typed name nobody matches becomes a new person.
 */
export function PeoplePicker({
  open,
  onClose,
  groups,
  people,
  picked,
  onPickGroup,
  onDone,
  findContacts,
  createPerson,
}: {
  open: boolean;
  onClose: () => void;
  groups: SplitGroup[];
  /** Everyone you already split with, without you. */
  people: PickablePerson[];
  picked: PickablePerson[];
  onPickGroup: (group: SplitGroup) => void;
  onDone: (people: PickablePerson[]) => void;
  /** Phone app only: read and match the phone's contacts. */
  /** `quiet`: only if contacts were allowed before; never asks for permission. */
  findContacts?: ((fresh?: boolean, quiet?: boolean) => Promise<ContactsResult | null>) | undefined;
  /** Add someone new by name (and their number, from contacts). */
  createPerson?: ((name: string) => Promise<PickablePerson>) | undefined;
}) {
  const [query, setQuery] = React.useState("");
  const [selected, setSelected] = React.useState<PickablePerson[]>(picked);
  const [contacts, setContacts] = React.useState<ContactsState>({ status: "idle" });
  const [creating, setCreating] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const searchRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    if (!open) return;
    setSelected(picked);
    setQuery("");
    setError(null);
    // Contacts allowed before: show them straight away. Never asks for permission here.
    if (findContacts && contacts.status === "idle") void loadContacts(false, true);
    // picked/findContacts are read when the sheet opens, not tracked while it's open.
  }, [open]);

  async function loadContacts(fresh: boolean, quiet = false) {
    if (!findContacts) return;
    if (!quiet) setContacts({ status: "loading" });
    try {
      const result = await findContacts(fresh, quiet);
      setContacts(result ? { status: "ready", result } : quiet ? { status: "idle" } : { status: "denied" });
    } catch {
      setContacts(quiet ? { status: "idle" } : { status: "error" });
    }
  }

  const q = query.trim().toLowerCase();
  const matches = (s: string) => !q || s.toLowerCase().includes(q);
  const isPicked = (id: string) => selected.some((p) => p.userId === id);
  const toggle = (p: PickablePerson) =>
    setSelected((prev) => (prev.some((x) => x.userId === p.userId) ? prev.filter((x) => x.userId !== p.userId) : [...prev, p]));

  const personal = groups.find((g) => g.type === "personal");
  const shownGroups = groups.filter((g) => g.type !== "personal" && matches(g.name));
  const knownIds = new Set(people.map((p) => p.userId));
  const shownPeople = people.filter((p) => matches(p.displayName));
  const ready = contacts.status === "ready" ? contacts.result : null;
  const onSplitEco = (ready?.onSplitEco ?? []).filter((c) => !knownIds.has(c.userId) && (matches(c.displayName) || matches(c.contactName)));
  /** Picked people in none of the lists below, such as ones just added by name. */
  const added = selected.filter((p) => !knownIds.has(p.userId) && !(ready?.onSplitEco ?? []).some((c) => c.userId === p.userId) && matches(p.displayName));
  const knownNames = new Set([...people, ...selected].map((p) => p.displayName.toLowerCase()));
  const otherContacts = (ready?.others ?? []).filter((c) => !knownNames.has(c.name.toLowerCase()) && (matches(c.name) || (q && c.e164.includes(q.replace(/\D/g, "") || "_"))));
  const exact =
    !!q &&
    [...people.map((p) => p.displayName), ...(ready?.onSplitEco ?? []).map((c) => c.displayName), ...selected.map((p) => p.displayName)].some(
      (n) => n.toLowerCase() === q,
    );

  const addNew = async (name: string) => {
    if (!createPerson || creating) return;
    setCreating(name);
    setError(null);
    try {
      const person = await createPerson(name.trim());
      setSelected((prev) => (prev.some((x) => x.userId === person.userId) ? prev : [...prev, person]));
      setQuery("");
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : `Couldn't add ${name}`);
    } finally {
      setCreating(null);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          className="fixed inset-0 z-[85] flex items-stretch justify-center bg-black/30 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Add people"
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            e.stopPropagation();
            onClose();
          }}
        >
          <motion.div
            initial={{ y: 40, opacity: 0.6 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            transition={{ duration: 0.24, ease: [0.2, 0.8, 0.2, 1] }}
            className="flex w-full flex-col bg-[var(--sw-bg)] text-[var(--sw-fg)] sm:max-h-[80vh] sm:max-w-[480px] sm:rounded-2xl sm:shadow-2xl"
          >
            {/* Bar: cancel · title · done */}
            <header className="flex shrink-0 items-center gap-3 px-4 pb-2 pt-[max(12px,calc(env(safe-area-inset-top)_+_4px))]">
              <button type="button" aria-label="Cancel" onClick={onClose} className={ROUND_BTN}>
                <X className="h-5 w-5" />
              </button>
              <h2 className="flex-1 text-center text-[17px] font-bold">Add people</h2>
              <button
                type="button"
                onClick={() => onDone(selected)}
                className="h-11 rounded-full bg-[var(--sw-main)] px-4 text-[15px] font-bold text-[var(--sw-on-main)] active:opacity-80"
              >
                Done{selected.length ? ` · ${selected.length}` : ""}
              </button>
            </header>

            {/* Search */}
            <div className="shrink-0 px-4 pb-2">
              <label className="flex h-11 items-center gap-2 rounded-xl bg-[var(--sw-bg-2)] px-3">
                <Search className="h-[18px] w-[18px] shrink-0 text-[var(--sw-muted)]" />
                <input
                  ref={searchRef}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && q && !exact && createPerson) void addNew(query);
                  }}
                  placeholder="Name, group or number"
                  aria-label="Search people and groups"
                  className="min-w-0 flex-1 border-0 bg-transparent text-[17px] outline-none placeholder:text-[var(--sw-muted)]"
                />
                {query && (
                  <button type="button" aria-label="Clear search" onClick={() => setQuery("")} className="rounded-full p-1 text-[var(--sw-muted)]">
                    <X className="h-4 w-4" />
                  </button>
                )}
              </label>
            </div>

            {/* Picked */}
            {selected.length > 0 && (
              <div className="flex shrink-0 gap-2 overflow-x-auto px-4 pb-2 [scrollbar-width:none]">
                {selected.map((p) => (
                  <button
                    key={p.userId}
                    type="button"
                    onClick={() => toggle(p)}
                    aria-label={`Remove ${p.displayName}`}
                    className="flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--sw-tint)] py-1 pl-1 pr-2.5 text-[15px] font-semibold text-[var(--sw-fg)]"
                  >
                    <PatternAvatar seed={p.userId} name={p.displayName} size={24} />
                    {p.displayName}
                    <X className="h-3.5 w-3.5 opacity-70" />
                  </button>
                ))}
              </div>
            )}

            <div className="min-h-0 flex-1 overflow-y-auto pb-[max(16px,env(safe-area-inset-bottom))]">
              {q && !exact && createPerson && (
                <Row
                  icon={<span className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--sw-tint)] text-[var(--sw-fg)]"><UserPlus className="h-5 w-5" /></span>}
                  title={`Add “${query.trim()}”`}
                  subtitle="A new person; invite them later"
                  onClick={() => void addNew(query)}
                  trailing={creating === query.trim() ? <Loader2 className="h-5 w-5 animate-spin text-[var(--sw-muted)]" /> : null}
                />
              )}
              {error && <p className="px-4 py-2 text-[15px] text-[var(--sw-err-fg)]">{error}</p>}

              {added.length > 0 && (
                <Section title="Added">
                  {added.map((p) => (
                    <Row
                      key={p.userId}
                      icon={<PatternAvatar seed={p.userId} name={p.displayName} size={40} />}
                      title={p.displayName}
                      onClick={() => toggle(p)}
                      trailing={<Tick on />}
                    />
                  ))}
                </Section>
              )}

              {!q && personal && (
                <Section title="Quick">
                  <Row
                    icon={<PersonIcon size={40} />}
                    title="Just me"
                    subtitle="Personal spending, no balances"
                    onClick={() => onPickGroup(personal)}
                  />
                </Section>
              )}

              {shownGroups.length > 0 && (
                <Section title="Groups">
                  {shownGroups.map((g) => (
                    <Row
                      key={g.id}
                      icon={<GroupTypeArt type={g.type} size={40} radius={10} />}
                      title={g.name}
                      subtitle={`Everyone in it · ${g.members.length} ${g.members.length === 1 ? "person" : "people"}`}
                      onClick={() => onPickGroup(g)}
                    />
                  ))}
                </Section>
              )}

              {shownPeople.length > 0 && (
                <Section title="People">
                  {shownPeople.map((p) => (
                    <Row
                      key={p.userId}
                      icon={<PatternAvatar seed={p.userId} name={p.displayName} size={40} />}
                      title={p.displayName}
                      onClick={() => toggle(p)}
                      trailing={<Tick on={isPicked(p.userId)} />}
                    />
                  ))}
                </Section>
              )}

              {findContacts && contacts.status !== "ready" && !q && (
                <div className="mx-4 my-3 rounded-2xl bg-[var(--sw-bg-2)] p-4">
                  <div className="flex items-start gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--sw-tint)] text-[var(--sw-fg)]">
                      <BookUser className="h-5 w-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[17px] font-semibold">Find friends from your contacts</p>
                      <p className="text-[13px] text-[var(--sw-muted)]">
                        {contacts.status === "denied"
                          ? "SplitEco can't see your contacts. Allow it in your phone's Settings."
                          : contacts.status === "error"
                            ? "Couldn't check your contacts. Try again."
                            : "SplitEco reads the phone numbers in your contacts, scrambles them on your phone, and sends the scrambled numbers to our servers to check who is already on SplitEco. Your contacts are not stored."}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={contacts.status === "loading"}
                    onClick={() => void loadContacts(true)}
                    className="mt-3 flex h-10 w-full items-center justify-center gap-2 rounded-full bg-[var(--sw-main)] text-[15px] font-bold text-[var(--sw-on-main)] disabled:opacity-60"
                  >
                    {contacts.status === "loading" ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    {contacts.status === "loading" ? "Checking contacts…" : contacts.status === "idle" ? "Allow contacts" : "Try again"}
                  </button>
                </div>
              )}

              {onSplitEco.length > 0 && (
                <Section title="On SplitEco">
                  {onSplitEco.map((c) => {
                    const p = { userId: c.userId, displayName: c.displayName, avatarColor: c.avatarColor };
                    return (
                      <Row
                        key={c.userId}
                        icon={
                          c.avatarUrl ? (
                            <img src={c.avatarUrl} alt="" className="h-10 w-10 rounded-full object-cover" />
                          ) : (
                            <PatternAvatar seed={c.userId} name={c.displayName} size={40} />
                          )
                        }
                        title={c.displayName}
                        subtitle={c.contactName !== c.displayName ? `${c.contactName} in your contacts` : "In your contacts"}
                        badge
                        onClick={() => toggle(p)}
                        trailing={<Tick on={isPicked(c.userId)} />}
                      />
                    );
                  })}
                </Section>
              )}

              {otherContacts.length > 0 && createPerson && (
                <Section title="Other contacts">
                  {otherContacts.slice(0, q ? 50 : 30).map((c) => (
                    <Row
                      key={`${c.name}|${c.e164}`}
                      icon={<PatternAvatar seed={c.e164} name={c.name} size={40} />}
                      title={c.name}
                      subtitle={maskPhone(c.e164)}
                      onClick={() => void addNew(c.name)}
                      trailing={
                        creating === c.name ? (
                          <Loader2 className="h-5 w-5 animate-spin text-[var(--sw-muted)]" />
                        ) : (
                          <span className="rounded-full border border-[var(--sw-line-strong)] px-3 py-1 text-[13px] font-semibold">Add</span>
                        )
                      }
                    />
                  ))}
                  {!q && otherContacts.length > 30 && (
                    <p className="px-4 py-2 text-[13px] text-[var(--sw-muted)]">Search to find the other {otherContacts.length - 30}.</p>
                  )}
                </Section>
              )}

              {ready?.limited && !q && (
                <p className="px-4 py-3 text-[13px] text-[var(--sw-muted)]">SplitEco can see only the contacts you chose. Change that in Settings › SplitEco › Contacts.</p>
              )}

              {q && !shownGroups.length && !shownPeople.length && !onSplitEco.length && !otherContacts.length && !createPerson && (
                <p className="px-4 py-6 text-center text-[15px] text-[var(--sw-muted)]">No one matches “{query.trim()}”.</p>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="pt-2">
      <h3 className="px-4 pb-1 pt-2 text-[13px] font-semibold uppercase tracking-wide text-[var(--sw-muted)]">{title}</h3>
      <ul>{children}</ul>
    </section>
  );
}

function Row({
  icon,
  title,
  subtitle,
  badge,
  trailing,
  onClick,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle?: string;
  badge?: boolean;
  trailing?: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <li>
      <button type="button" onClick={onClick} className="flex w-full items-center gap-3 px-4 py-2 text-left active:bg-[var(--sw-bg-2)] md:hover:bg-[var(--sw-bg-2)]">
        <span className="shrink-0">{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-[17px]">{title}</span>
            {badge && (
              <span className="shrink-0 rounded-full bg-[var(--sw-tint)] px-1.5 py-px text-[11px] font-bold text-[var(--sw-pos)]">SplitEco</span>
            )}
          </span>
          {subtitle && <span className="block truncate text-[13px] text-[var(--sw-muted)]">{subtitle}</span>}
        </span>
        {trailing}
      </button>
    </li>
  );
}

function Tick({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition-colors",
        on ? "border-[var(--sw-main)] bg-[var(--sw-main)] text-[var(--sw-on-main)]" : "border-[var(--sw-line-strong)]",
      )}
    >
      {on && <Check className="h-4 w-4" strokeWidth={3} />}
    </span>
  );
}
