"use client";

import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, BookUser, Check, List, Loader2, Search, UserPlus, X } from "lucide-react";
import type { SplitExpenseCategory, SplitGroup } from "@saas/contracts/splits";
import { maskPhone } from "@saas/contracts/splits";
import type { ContactsResult } from "@/lib/contacts";
import { cn } from "@/lib/cn";
import { andList, findAnswers, groupAdds, oftenWith, readyAnswers, sharedGroups, splitGroups, type AnswerExpense, type Why } from "@/lib/ready-answers";
import { CATEGORY_META } from "@/lib/splits-format";
import { useVisualViewport } from "@/lib/use-visual-viewport";
import { GroupTypeArt } from "./group-type-art";
import { PatternAvatar, PersonIcon, ROUND_BTN } from "./kit";

export interface PickablePerson {
  userId: string;
  displayName: string;
  avatarColor: string;
}

type ContactsState = { status: "idle" } | { status: "loading" } | { status: "denied" } | { status: "error" } | { status: "ready"; result: ContactsResult };

const firstName = (p: { displayName: string }) => p.displayName.split(" ")[0]!;
const peopleCount = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;
const groupCount = (n: number) => `${n} ${n === 1 ? "group" : "groups"}`;

function dayWords(iso: string): string {
  const d = new Date(iso);
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) });
}
function reason(why: Why): string {
  switch (why.kind) {
    case "last":
    case "before":
      return `last used ${dayWords(why.at)}`;
    case "people":
      return `${why.description}, ${dayWords(why.at)}`;
    case "category":
      return `you add ${CATEGORY_META[why.category].label.toLowerCase()} here`;
    case "personal":
      return "Only you see it";
  }
}

/** Up to three faces on top of each other. */
export function Faces({ people, size }: { people: readonly { userId: string; displayName: string }[]; size: number }) {
  return (
    <span className="flex shrink-0" aria-hidden>
      {people.slice(0, 3).map((p, i) => (
        <PatternAvatar key={p.userId} seed={p.userId} name={p.displayName} size={size} className={cn("rounded-full ring-2 ring-[var(--sw-bg)]", i > 0 && "-ml-2")} />
      ))}
    </span>
  );
}

/**
 * Who an expense is with (epic add-expense-people, AP-1). It opens on up to
 * four ready answers from your own past splits, each with its reason; nobody is
 * picked until one is tapped. One line at the bottom finds anyone else, and a
 * group that everyone picked is in is offered, never chosen for you.
 */
export function PeoplePicker({
  open,
  onClose,
  me,
  groups,
  people,
  expenses,
  category,
  currentGroupId,
  groupsOnly = false,
  picked,
  onPickGroup,
  onDone,
  findContacts,
  createPerson,
}: {
  open: boolean;
  onClose: () => void;
  me: string;
  groups: SplitGroup[];
  /** Everyone you already split with, without you. */
  people: PickablePerson[];
  /** Where the ready answers come from. */
  expenses: readonly AnswerExpense[];
  category: SplitExpenseCategory;
  /** The group in use now; "" for none. */
  currentGroupId: string;
  /** Changing an expense that is in a group: it can move to another one, but not out of them all. */
  groupsOnly?: boolean;
  picked: PickablePerson[];
  onPickGroup: (group: SplitGroup) => void;
  /** Nobody means Personal. */
  onDone: (people: PickablePerson[]) => void;
  /** Phone app only: read and match the phone's contacts. */
  /** `quiet`: only if contacts were allowed before; never asks for permission. */
  findContacts?: ((fresh?: boolean, quiet?: boolean) => Promise<ContactsResult | null>) | undefined;
  /** Add someone new by name (and their number, from contacts). */
  createPerson?: ((name: string) => Promise<PickablePerson>) | undefined;
}) {
  const [query, setQuery] = React.useState("");
  const [selected, setSelected] = React.useState<PickablePerson[]>(picked);
  const [browse, setBrowse] = React.useState<null | "people" | "groups">(null);
  /** "See all 7": the groups these people share, as a list of its own. */
  const [seeAll, setSeeAll] = React.useState<string[] | null>(null);
  const [contacts, setContacts] = React.useState<ContactsState>({ status: "idle" });
  const [creating, setCreating] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const searchRef = React.useRef<HTMLInputElement | null>(null);
  const sheetRef = React.useRef<HTMLDivElement | null>(null);
  const keyboardBox = useVisualViewport(open);

  React.useEffect(() => {
    if (!open) return;
    setSelected(picked);
    setQuery("");
    setBrowse(null);
    setSeeAll(null);
    setError(null);
    // Contacts allowed before: have them ready for typing. Never asks for permission here.
    if (findContacts && contacts.status === "idle") void loadContacts(false, true);
    // With a mouse and keyboard, typing is the quickest way; on a phone the answers come first, without the keyboard.
    if (window.matchMedia("(pointer: fine)").matches) setTimeout(() => searchRef.current?.focus(), 60);
    else setTimeout(() => sheetRef.current?.focus(), 60);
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

  const ready = contacts.status === "ready" ? contacts.result : null;
  const byId = new Map([...people, ...selected].map((p) => [p.userId, p] as const));
  const nameOf = (id: string) => (byId.has(id) ? firstName(byId.get(id)!) : (groups.flatMap((g) => g.members).find((m) => m.userId === id)?.displayName.split(" ")[0] ?? "Someone"));
  const names = (ids: readonly string[]) => andList(ids.map(nameOf));
  const ids = selected.map((p) => p.userId);
  const isPicked = (id: string) => ids.includes(id);
  const splittable = splitGroups(groups, me);

  const q = query.trim();
  const change = (next: PickablePerson[]) => {
    setSelected(next);
    setQuery("");
    setSeeAll(null);
    setError(null);
  };
  const toggle = (p: PickablePerson) => change(isPicked(p.userId) ? selected.filter((x) => x.userId !== p.userId) : [...selected, p]);
  const personal = groups.find((g) => g.type === "personal");
  const pickPersonal = () => (personal ? onPickGroup(personal) : onDone([]));

  const everyone = [...people, ...selected.filter((p) => !people.some((x) => x.userId === p.userId))];
  const found = findAnswers(q, everyone, groups, me);
  const knownIds = new Set(everyone.map((p) => p.userId));
  const knownNames = new Set(everyone.map((p) => p.displayName.toLowerCase()));
  const like = (s: string) => s.toLowerCase().includes(q.toLowerCase());
  const onSplitEco = q ? (ready?.onSplitEco ?? []).filter((c) => !knownIds.has(c.userId) && (like(c.displayName) || like(c.contactName))).slice(0, 5) : [];
  const digits = q.replace(/\D/g, "");
  const otherContacts = q ? (ready?.others ?? []).filter((c) => !knownNames.has(c.name.toLowerCase()) && (like(c.name) || (digits.length > 2 && c.e164.includes(digits)))).slice(0, 5) : [];
  const exact = [...everyone, ...onSplitEco].some((p) => p.displayName.toLowerCase() === q.toLowerCase());
  const named = found.people.length > 1 && found.of.length === found.people.length;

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
  const az = <T,>(list: readonly T[], name: (t: T) => string) => list.filter((t) => !q || like(name(t))).sort((a, b) => name(a).localeCompare(name(b)));
  const groupsFound = az(splittable, (g) => g.name);
  /** Enter takes what is at the top. */
  const takeFirst = () => {
    if (groupsOnly) return groupsFound[0] && q ? onPickGroup(groupsFound[0]) : undefined;
    if (!q) return selected.length > 0 ? onDone(selected) : undefined;
    if (named) return change([...selected, ...found.people.filter((p) => !isPicked(p.userId))]);
    const p = found.people[0];
    if (p) return isPicked(p.userId) ? setQuery("") : toggle(p);
    if (found.groups[0]) return onPickGroup(found.groups[0]);
    if (onSplitEco[0]) return toggle(onSplitEco[0]);
    if (createPerson) void addNew(q);
  };

  const personRow = (p: PickablePerson, subtitle?: string) => (
    <Row
      key={p.userId}
      icon={<PatternAvatar seed={p.userId} name={p.displayName} size={42} />}
      title={p.displayName}
      {...(subtitle ? { subtitle } : {})}
      onClick={() => toggle(p)}
      checked={isPicked(p.userId)}
      trailing={<Tick on={isPicked(p.userId)} />}
    />
  );
  const groupRow = (g: SplitGroup, subtitle: string, now = false) => (
    <Row
      key={g.id}
      icon={<GroupTypeArt type={g.type} size={42} radius={11} />}
      title={g.name}
      subtitle={subtitle}
      onClick={() => onPickGroup(g)}
      trailing={now ? <Now /> : null}
    />
  );
  const everyoneIn = (g: SplitGroup) => `Everyone, ${peopleCount(g.members.length)}`;
  const adds = (g: SplitGroup, who: readonly string[]) => {
    const more = groupAdds(g, who, me);
    if (more.length === 0) return "Exactly these people";
    return `Adds ${more.length > 3 ? `${names(more.slice(0, 2))} and ${more.length - 2} others` : names(more)} · ${peopleCount(g.members.length)}`;
  };
  /** The groups these people share: offered above the rest, and easy to pass by. */
  const shared = (who: readonly string[], most: number, skip: readonly SplitGroup[] = []) => {
    const list = sharedGroups(who, groups, expenses, me).filter((g) => !skip.includes(g));
    if (list.length === 0) return null;
    return (
      <Section
        title={`Groups with ${names(who)}`}
        action={list.length > most ? { label: `See all ${list.length}`, run: () => setSeeAll([...who]) } : undefined}
      >
        {list.slice(0, most).map((g) => groupRow(g, adds(g, who)))}
      </Section>
    );
  };
  const newPersonRow = q && !exact && createPerson && (
    <Row
      icon={
        <span className="flex h-[42px] w-[42px] items-center justify-center rounded-full bg-[var(--sw-tint)] text-[var(--sw-fg)]">
          <UserPlus className="h-5 w-5" />
        </span>
      }
      title={`Add “${q}”`}
      subtitle="Someone new, added by name"
      onClick={() => void addNew(q)}
      trailing={creating === q ? <Loader2 className="h-5 w-5 animate-spin text-[var(--sw-muted)] motion-reduce:animate-none" /> : null}
    />
  );
  const inGroups = (id: string) => {
    const n = splittable.filter((g) => g.members.some((m) => m.userId === id)).length;
    return n > 0 ? `In ${groupCount(n)}` : undefined;
  };

  let body: React.ReactNode;
  if (groupsOnly) {
    body = (
      <>
        <ul className="pt-1">{groupsFound.map((g) => groupRow(g, everyoneIn(g), g.id === currentGroupId))}</ul>
        {groupsFound.length === 0 && <p className="px-4 py-8 text-center text-[15px] text-[var(--sw-muted)]">No group called “{q}”</p>}
        <p className="px-4 py-3 text-[13px] text-[var(--sw-muted)]">To split it without a group, add it again there and delete this one.</p>
      </>
    );
  } else if (seeAll) {
    body = (
      <Section title={`Groups with ${names(seeAll)}`} action={{ label: "Back", run: () => setSeeAll(null) }}>
        {sharedGroups(seeAll, groups, expenses, me).map((g) => groupRow(g, adds(g, seeAll)))}
      </Section>
    );
  } else if (browse) {
    const ps = az(everyone, (p) => p.displayName);
    const gs = groupsFound;
    body = (
      <>
        <div role="tablist" aria-label="Show" className="mx-4 mb-1 mt-2 grid grid-cols-2 gap-1 rounded-xl bg-[var(--sw-bg-2)] p-1">
          {(["people", "groups"] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={browse === t}
              onClick={() => setBrowse(t)}
              className={cn("h-9 rounded-lg text-[15px] font-bold", browse === t ? "bg-[var(--sw-bg)] shadow-sm" : "text-[var(--sw-muted)]")}
            >
              {t === "people" ? "People" : "Groups"}
            </button>
          ))}
        </div>
        <ul>{browse === "people" ? ps.map((p) => personRow(p, inGroups(p.userId))) : gs.map((g) => groupRow(g, everyoneIn(g), g.id === currentGroupId))}</ul>
        {(browse === "people" ? ps : gs).length === 0 && (
          <p className="px-4 py-8 text-center text-[15px] text-[var(--sw-muted)]">{q ? `No ${browse === "people" ? "person" : "group"} called “${q}”` : browse === "people" ? "Nobody here yet" : "No groups yet"}</p>
        )}
        {browse === "people" && <ul>{newPersonRow}</ul>}
      </>
    );
  } else if (q) {
    // One person found, or several named together, brings the groups they share; otherwise each says how many.
    const who = [...new Set([...ids, ...found.of])];
    body = (
      <>
        <ul className="pt-1">
          {named && (
            <Row
              icon={<Faces people={found.people} size={32} />}
              title={andList(found.people.map(firstName))}
              subtitle="No group"
              onClick={() => onDone([...selected, ...found.people.filter((p) => !isPicked(p.userId))])}
            />
          )}
          {found.people.map((p) => personRow(p, found.of.length > 0 ? undefined : inGroups(p.userId)))}
          {found.groups.map((g) => groupRow(g, everyoneIn(g), g.id === currentGroupId))}
          {onSplitEco.map((c) => (
            <Row
              key={c.userId}
              icon={<PatternAvatar seed={c.userId} name={c.displayName} size={42} photoUrl={c.avatarUrl} />}
              title={c.displayName}
              subtitle={c.contactName !== c.displayName ? `${c.contactName} in your contacts` : "In your contacts"}
              badge
              onClick={() => toggle({ userId: c.userId, displayName: c.displayName, avatarColor: c.avatarColor })}
              trailing={<Tick on={false} />}
            />
          ))}
        </ul>
        {found.of.length > 0 && shared(who, 3, found.groups)}
        <ul>
          {createPerson &&
            otherContacts.map((c) => (
              <Row
                key={`${c.name}|${c.e164}`}
                icon={<PatternAvatar seed={c.e164} name={c.name} size={42} />}
                title={c.name}
                subtitle={`Your contacts · ${maskPhone(c.e164)}`}
                onClick={() => void addNew(c.name)}
                trailing={creating === c.name ? <Loader2 className="h-5 w-5 animate-spin text-[var(--sw-muted)] motion-reduce:animate-none" /> : null}
              />
            ))}
          {newPersonRow}
        </ul>
        {!createPerson && found.people.length + found.groups.length + onSplitEco.length === 0 && (
          <p className="px-4 py-6 text-center text-[15px] text-[var(--sw-muted)]">No one matches “{q}”.</p>
        )}
        {findContacts && contacts.status !== "ready" && (
          <div className="mx-4 my-3 rounded-2xl bg-[var(--sw-bg-2)] p-4">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--sw-tint)] text-[var(--sw-fg)]">
                <BookUser className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[17px] font-semibold">Look in your contacts too</p>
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
              className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-full bg-[var(--sw-main)] text-[15px] font-bold text-[var(--sw-on-main)] disabled:opacity-60"
            >
              {contacts.status === "loading" ? <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" /> : null}
              {contacts.status === "loading" ? "Checking contacts…" : contacts.status === "idle" ? "Continue" : "Try again"}
            </button>
          </div>
        )}
        {ready?.limited && (
          <p className="px-4 py-3 text-[13px] text-[var(--sw-muted)]">SplitEco can see only the contacts you chose. Change that in Settings › SplitEco › Contacts.</p>
        )}
      </>
    );
  } else if (selected.length > 0) {
    const offer = shared(ids, 2);
    const near = oftenWith(ids, groups, me, offer ? 3 : 4).flatMap((n) => {
      const p = people.find((x) => x.userId === n.userId);
      return p ? [{ p, groups: n.groups }] : [];
    });
    body = (
      <>
        {offer}
        <Section title={near.length > 0 ? "Add someone else?" : "Type to add someone else"} action={{ label: "Start over", run: () => change([]) }}>
          {near.map((n) => personRow(n.p, `In ${groupCount(n.groups)} with ${selected.length === 1 ? firstName(selected[0]!) : "them"}`))}
        </Section>
      </>
    );
  } else {
    body = (
      <Section title="Suggested from your past splits">
        {readyAnswers(expenses, groups, me, category, (id) => byId.has(id)).map((a) => {
          if ("groupId" in a) {
            const g = groups.find((x) => x.id === a.groupId)!;
            return groupRow(g, `${everyoneIn(g)} · ${reason(a.why)}`, g.id === currentGroupId);
          }
          if ("people" in a) {
            const who = a.people.map((id) => byId.get(id)!);
            return (
              <Row
                key="people"
                icon={<Faces people={who} size={who.length > 1 ? 30 : 42} />}
                title={andList(who.map(firstName))}
                subtitle={`No group · ${reason(a.why)}`}
                onClick={() => onDone(who)}
              />
            );
          }
          return (
            <Row
              key="personal"
              icon={<PersonIcon size={42} />}
              title="Personal"
              subtitle={reason(a.why)}
              onClick={pickPersonal}
              trailing={picked.length === 0 && (!currentGroupId || currentGroupId === personal?.id) ? <Now /> : null}
            />
          );
        })}
      </Section>
    );
  }

  const offered = browse && !seeAll ? sharedGroups(ids, groups, expenses, me) : [];
  const tall = !!browse || !!q || !!seeAll;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          className="fixed inset-0 z-[85] flex items-end justify-center bg-black/40 sm:items-center sm:p-4"
          {...(keyboardBox ? { style: { top: keyboardBox.top, height: keyboardBox.height, bottom: "auto" } } : {})}
          role="dialog"
          aria-modal="true"
          aria-label={groupsOnly ? "Which group?" : "Who’s in this?"}
          onClick={onClose}
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            e.stopPropagation();
            if (seeAll) setSeeAll(null);
            else if (browse) setBrowse(null);
            else onClose();
          }}
        >
          <motion.div
            ref={sheetRef}
            tabIndex={-1}
            initial={{ y: 60 }}
            animate={{ y: 0 }}
            exit={{ y: 60 }}
            transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}
            onClick={(e) => e.stopPropagation()}
            className={cn(
              "flex w-full flex-col overflow-hidden rounded-t-[24px] bg-[var(--sw-bg)] text-[var(--sw-fg)] shadow-2xl outline-none transition-[height] duration-300 ease-out motion-reduce:transition-none sm:h-[min(600px,84dvh)] sm:max-w-[460px] sm:rounded-[20px]",
              keyboardBox ? "h-full rounded-t-none" : tall ? "h-[calc(100dvh_-_max(24px,env(safe-area-inset-top)))]" : "h-[min(520px,72dvh)]",
            )}
          >
            <header className="flex shrink-0 items-center gap-3 px-4 pb-1 pt-3">
              <button
                type="button"
                aria-label={browse ? "Back" : "Cancel"}
                onClick={() => {
                  if (!browse) return onClose();
                  setBrowse(null);
                  setQuery("");
                }}
                className={ROUND_BTN}
              >
                {browse ? <ArrowLeft className="h-5 w-5" /> : <X className="h-5 w-5" />}
              </button>
              <h2 className="flex-1 text-center text-[17px] font-bold">{groupsOnly ? "Which group?" : "Who’s in this?"}</h2>
              <button
                type="button"
                aria-label="Browse everyone"
                title="Browse everyone"
                onClick={() => {
                  setSeeAll(null);
                  setBrowse("people");
                }}
                className={cn(ROUND_BTN, (browse || groupsOnly) && "invisible")}
              >
                <List className="h-5 w-5" />
              </button>
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-3">
              {error && (
                <p role="alert" className="px-4 py-2 text-[15px] text-[var(--sw-err-fg)]">
                  {error}
                </p>
              )}
              {body}
            </div>

            {/* The one line for anyone else, with who is picked sitting in it. */}
            <div className="shrink-0 border-t border-[var(--sw-line)] px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3">
              {offered[0] && (
                <div className="mb-2 flex items-center gap-2 text-[15px] font-bold">
                  <button type="button" onClick={() => onPickGroup(offered[0]!)} className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-xl bg-[var(--sw-tint)] px-3">
                    <GroupTypeArt type={offered[0].type} size={26} radius={8} />
                    <span className="truncate">
                      Use {offered[0].name}, all {offered[0].members.length}
                    </span>
                  </button>
                  {offered.length > 1 && (
                    <button type="button" onClick={() => setSeeAll(ids)} className="h-11 shrink-0 px-2 underline">
                      See all {offered.length}
                    </button>
                  )}
                </div>
              )}
              <div className="flex items-end gap-2">
                <label className="flex min-h-11 min-w-0 flex-1 cursor-text flex-wrap items-center gap-1.5 rounded-[22px] bg-[var(--sw-bg-2)] px-3 py-1.5">
                  {selected.length === 0 && <Search className="h-[18px] w-[18px] shrink-0 text-[var(--sw-muted)]" aria-hidden />}
                  {selected.length > 0 && (
                    <span className="flex max-h-[84px] max-w-full flex-wrap gap-1.5 overflow-y-auto">
                      {selected.map((p) => (
                        <button
                          key={p.userId}
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            toggle(p);
                          }}
                          aria-label={`Remove ${p.displayName}`}
                          className="flex h-8 max-w-[150px] items-center gap-1.5 rounded-full bg-[var(--sw-bg-3)] pl-1 pr-2 text-[15px] font-bold"
                        >
                          <PatternAvatar seed={p.userId} name={p.displayName} size={24} />
                          <span className="truncate">{firstName(p)}</span>
                          <X className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden />
                        </button>
                      ))}
                    </span>
                  )}
                  <input
                    ref={searchRef}
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setSeeAll(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        takeFirst();
                      } else if (e.key === "Backspace" && !query && selected.length > 0) toggle(selected[selected.length - 1]!);
                    }}
                    placeholder={groupsOnly ? "Type a group's name" : browse ? "Type to narrow it down" : selected.length > 0 ? "Anyone else?" : "Someone else? Type a name or group"}
                    aria-label={groupsOnly ? "Type a group's name" : "Type a name or a group"}
                    autoComplete="off"
                    autoCapitalize="words"
                    enterKeyHint="done"
                    className="h-8 min-w-[110px] flex-1 border-0 bg-transparent text-[16px] outline-none placeholder:text-[var(--sw-muted)]"
                  />
                  {query && (
                    <button type="button" aria-label="Clear" onClick={() => setQuery("")} className="rounded-full p-1 text-[var(--sw-muted)]">
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </label>
                {selected.length > 0 && (
                  <motion.button
                    type="button"
                    initial={{ scale: 0.6, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    onClick={() => onDone(selected)}
                    aria-label="Done"
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--sw-main)] text-[var(--sw-on-main)]"
                  >
                    <Check className="h-5 w-5" strokeWidth={3} />
                  </motion.button>
                )}
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function Section({ title, action, children }: { title: string; action?: { label: string; run: () => void } | undefined; children: React.ReactNode }) {
  return (
    <section className="pt-1">
      <div className="flex min-h-11 items-center gap-3 px-4">
        <h3 className="min-w-0 flex-1 truncate text-[15px] text-[var(--sw-muted)]">{title}</h3>
        {action && (
          <button type="button" onClick={action.run} className="h-11 shrink-0 text-[15px] font-bold underline">
            {action.label}
          </button>
        )}
      </div>
      <ul>{children}</ul>
    </section>
  );
}

function Now() {
  return (
    <span className="flex shrink-0 items-center gap-1 text-[13px] font-bold text-[var(--sw-muted)]">
      <Check className="h-4 w-4" aria-hidden />
      Now
    </span>
  );
}

function Row({
  icon,
  title,
  subtitle,
  badge,
  trailing,
  checked,
  onClick,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle?: string;
  badge?: boolean;
  trailing?: React.ReactNode;
  /** One of several to tick; leave out where a tap chooses. */
  checked?: boolean;
  onClick: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        {...(checked === undefined ? {} : { role: "checkbox", "aria-checked": checked })}
        onClick={onClick}
        className="flex min-h-[60px] w-full items-center gap-3 px-4 py-2 text-left active:bg-[var(--sw-bg-2)] md:hover:bg-[var(--sw-bg-2)]"
      >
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
