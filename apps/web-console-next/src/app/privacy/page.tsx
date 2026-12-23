import type { Metadata } from "next";
import { LegalPage } from "@/components/splits/legal-page";

export const metadata: Metadata = { title: "Privacy · SplitEco" };

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy policy" updated="23 December 2026">
      <p>
        SplitEco helps you split expenses with friends. This page says what we keep, why, who helps us run the
        service, and how to have your data removed.
      </p>
      <h2>What we keep</h2>
      <ul>
        <li>
          Your account: your phone number, the name you choose, and, if you add them, an email address, a linked
          Google account and a profile photo.
        </li>
        <li>What you put in: groups, expenses, payments, comments, recurring expenses and the people you add.</li>
        <li>Receipt photos you attach or ask us to read, and UPI IDs you save for settling up.</li>
        <li>If you turn on notifications, a push address for that device, or in the phone apps a device token.</li>
        <li>
          With your phone number: that you&rsquo;ve verified it, and your &ldquo;Let friends find me by this
          number&rdquo; choice. While you verify it we keep the code, scrambled, for a few minutes.
        </li>
        <li>Basic request logs (time, route, errors) to keep the service working and secure.</li>
      </ul>
      <h2>Your phone&rsquo;s contacts</h2>
      <p>
        In the SplitEco phone apps you can choose to find friends from your contacts. We only read them after you
        allow it, and only when you ask. The app scrambles each phone number on your phone (a one-way SHA-256 hash)
        and sends only those to us, to check which belong to SplitEco users who verified their number and left
        &ldquo;Let friends find me&rdquo; on. We don&rsquo;t keep your contacts or their hashes, and we never show
        anyone else&rsquo;s phone number. A contact you add to an expense is saved by the name you pick.
      </p>
      <p>
        Hashing keeps numbers out of our requests and logs, but someone determined could still work a number out
        from its hash by trying every possible number, so we treat the hashes with the same care as the numbers.
      </p>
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
        <li>
          Google Firebase delivers notifications to the phone apps (through Apple for iPhone), and sends the text
          message with your code when you verify a phone number by SMS. It receives your device token or your phone
          number for that.
        </li>
        <li>
          WhatsApp (Meta) carries the code when you verify your number on WhatsApp instead. It sees your number and
          the message.
        </li>
      </ul>
      <h2>How long we keep it</h2>
      <p>
        As long as your account exists. Notifications are removed after 90 days. When you delete your account, your
        profile, sign-ins, devices and phone number are removed; expenses you shared with others stay in their groups under a
        removed name, so their balances still add up.
      </p>
      <h2>Your choices</h2>
      <ul>
        <li>Export a group or all your expenses as CSV from the app.</li>
        <li>
          Delete your account from Account → Delete account, or see <a href="/delete-account">how to delete your
          account</a> if you can&rsquo;t sign in.
        </li>
        <li>Turn notifications off per device or per kind in Account → Notifications.</li>
        <li>
          Remove your phone number, or turn off &ldquo;Let friends find me&rdquo;, in Account → Phone number. Contact
          access can be withdrawn at any time in your phone&rsquo;s settings.
        </li>
      </ul>
      <h2>Contact</h2>
      <p>Questions or requests: privacy@spliteco.app.</p>
    </LegalPage>
  );
}
