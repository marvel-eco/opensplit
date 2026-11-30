import type { Metadata } from "next";
import { LegalPage } from "@/components/splits/legal-page";

export const metadata: Metadata = { title: "Privacy · SplitEco" };

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy policy" updated="30 November 2026">
      <p>
        SplitEco helps you split expenses with friends. This page says what we keep, why, who helps us run the
        service, and how to have your data removed.
      </p>
      <h2>What we keep</h2>
      <ul>
        <li>Your account: email address, the name you choose, and a profile photo if you add one.</li>
        <li>What you put in: groups, expenses, payments, comments, recurring expenses and the people you add.</li>
        <li>Receipt photos you attach or ask us to read, and UPI IDs you save for settling up.</li>
        <li>If you turn on notifications, a push address for that device.</li>
        <li>Basic request logs (time, route, errors) to keep the service working and secure.</li>
      </ul>
      <h2>Who sees it</h2>
      <p>
        People in a group see that group&rsquo;s expenses, payments and members, including your name and, when you
        settle up, your UPI ID. We don&rsquo;t sell your data or use it for advertising.
      </p>
      <h2>Who helps us run SplitEco</h2>
      <ul>
        <li>Cloudflare hosts the app and stores its data.</li>
        <li>Anthropic reads a receipt photo when you choose &ldquo;Read with AI&rdquo;. Photos you only attach are not sent.</li>
        <li>Google, if you sign in with Google.</li>
        <li>Your browser&rsquo;s push service (Google, Apple or Mozilla) delivers notifications you turned on.</li>
      </ul>
      <h2>How long we keep it</h2>
      <p>
        As long as your account exists. Notifications are removed after 90 days. When you delete your account, your
        profile, sign-ins and devices are removed; expenses you shared with others stay in their groups under a
        removed name, so their balances still add up.
      </p>
      <h2>Your choices</h2>
      <ul>
        <li>Export a group or all your expenses as CSV from the app.</li>
        <li>Delete your account from Account → Delete account.</li>
        <li>Turn notifications off per device or per kind in Account → Notifications.</li>
      </ul>
      <h2>Contact</h2>
      <p>Questions or requests: privacy@spliteco.app.</p>
    </LegalPage>
  );
}
