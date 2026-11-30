import * as React from "react";
import Link from "next/link";

/** A plain, readable page for the legal texts (privacy, terms). */
export function LegalPage({ title, updated, children }: { title: string; updated: string; children: React.ReactNode }) {
  return (
    <main className="mx-auto min-h-screen max-w-[680px] bg-white px-5 py-10 text-[16px] leading-relaxed text-neutral-800 dark:bg-neutral-950 dark:text-neutral-200">
      <Link href="/" className="text-[14px] font-bold text-emerald-700 dark:text-emerald-400">
        ← SplitEco
      </Link>
      <h1 className="mt-6 text-[30px] font-bold leading-tight text-neutral-950 dark:text-white">{title}</h1>
      <p className="mt-1 text-[14px] text-neutral-500">Last updated {updated}</p>
      <div className="mt-8 space-y-5 [&_h2]:mt-8 [&_h2]:text-[19px] [&_h2]:font-bold [&_h2]:text-neutral-950 dark:[&_h2]:text-white [&_li]:ml-5 [&_li]:list-disc [&_ul]:space-y-1.5">
        {children}
      </div>
    </main>
  );
}
