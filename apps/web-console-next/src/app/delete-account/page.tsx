import type { Metadata } from "next";
import { LegalPage } from "@/components/splits/legal-page";

export const metadata: Metadata = { title: "Delete your account · SplitEco" };

/**
 * How to delete a SplitEco account and what goes with it. App stores ask for
 * a public page that says this (Google Play's account deletion requirement),
 * reachable without the app and without signing in.
 */
export default function DeleteAccountPage() {
  return (
    <LegalPage title="Delete your SplitEco account" updated="23 December 2026">
      <p>
        You can delete your SplitEco account yourself at any time, in the phone app or on the website. It takes
        effect at once.
      </p>
      <h2>In the app or on spliteco.app</h2>
      <ul>
        <li>Sign in.</li>
        <li>Open <b>Account</b>.</li>
        <li>
          Choose <b>Delete account</b>, confirm, and type DELETE.
        </li>
      </ul>
      <h2>If you can&rsquo;t sign in</h2>
      <p>
        Write to <a href="mailto:privacy@spliteco.app">privacy@spliteco.app</a> from the email address on your
        account, or tell us the phone number you signed up with. We&rsquo;ll check it is yours and delete the account
        within 30 days.
      </p>
      <h2>What is deleted</h2>
      <ul>
        <li>Your profile: name, phone number, email address, linked Google account and photo.</li>
        <li>Your sign-ins and the devices you turned notifications on for.</li>
        <li>Your notifications and notification settings.</li>
        <li>Receipts and bills you saved, with their photos.</li>
        <li>UPI IDs you saved, your budgets, and your repeating expenses.</li>
        <li>Connections to assistants and other apps you allowed.</li>
      </ul>
      <h2>What stays</h2>
      <p>
        Expenses and payments you shared with other people stay in their groups, so their balances still add up. Your
        name on them becomes &ldquo;Deleted user&rdquo;. Nothing that identifies you stays with them.
      </p>
      <h2>Deleting some of your data without deleting the account</h2>
      <ul>
        <li>Delete an expense, a payment or a comment where it appears.</li>
        <li>Delete saved bills in Account → Bills.</li>
        <li>Remove your email address or unlink Google in Account → Email.</li>
        <li>Stop friends finding you by your number in Account → Phone number.</li>
      </ul>
      <p>
        More in the <a href="/privacy">privacy policy</a>.
      </p>
    </LegalPage>
  );
}
