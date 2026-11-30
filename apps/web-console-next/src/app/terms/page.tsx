import type { Metadata } from "next";
import { LegalPage } from "@/components/splits/legal-page";

export const metadata: Metadata = { title: "Terms · SplitEco" };

export default function TermsPage() {
  return (
    <LegalPage title="Terms of use" updated="30 November 2026">
      <p>By using SplitEco you agree to these terms. They are short on purpose.</p>
      <h2>What SplitEco is</h2>
      <p>
        A tool to record shared expenses and work out who owes whom. It does not move money: payments, including
        UPI links it opens, happen in your own payment apps, between you and the other person.
      </p>
      <h2>Your account</h2>
      <ul>
        <li>Keep your sign-in to yourself; you are responsible for what is done with it.</li>
        <li>Only add people and details you have the right to share.</li>
        <li>Don&rsquo;t use SplitEco to harass anyone, break the law, or attack the service.</li>
      </ul>
      <h2>Your data</h2>
      <p>
        What you enter is yours. You let us store and show it to the people in your groups so the app works. See the{" "}
        <a href="/privacy" className="font-bold underline">privacy policy</a>.
      </p>
      <h2>No guarantees</h2>
      <p>
        We work to keep balances correct and the service up, but SplitEco is provided as is. Check amounts before you
        pay. We aren&rsquo;t liable for amounts paid or owed between users.
      </p>
      <h2>Changes and ending</h2>
      <p>
        We may update these terms and will change the date above when we do. You can stop using SplitEco and delete
        your account at any time; we may suspend accounts that break these terms.
      </p>
      <h2>Contact</h2>
      <p>support@spliteco.app</p>
    </LegalPage>
  );
}
