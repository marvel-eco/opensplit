import type { MigrationManifest } from "./types.js";

export const manifest: MigrationManifest = {
  version: 1,
  migrations: [
    {
      id: "000_control_baseline",
      context: "control",
      path: "000_control/up.sql",
      checksum:
        "c7f11499fa82d6fd2baa1af7fc75eeb73cd7be252af2e56841509c66001d638b",
      description:
        "Baseline control migration — creates the migration tracking schema",
    },
    {
      id: "010_identity_core",
      context: "identity",
      path: "010_identity_core/up.sql",
      checksum:
        "e8275904e2c60c42c6c977c208acd857086c6b93b35f552fd10e41ca16607872",
      description:
        "Identity persistence foundation — users, auth identities, login challenges, sessions",
    },
    {
      id: "020_membership_core",
      context: "membership",
      path: "020_membership_core/up.sql",
      checksum:
        "857bbac3e351b71a2549e6639127611e0918a16a6efe94fe0edb8d12dc7392d5",
      description:
        "Membership persistence foundation — organizations, members, invitations, role assignments",
    },
    {
      id: "030_events_audit_core",
      context: "events",
      path: "030_events_audit_core/up.sql",
      checksum:
        "13c451ca150371f301a85c3a00b36689a6108f31da05c8d1a3fa64b3b1b6bfb4",
      description:
        "Events/audit persistence foundation — canonical event log and audit entry projections",
    },
    {
      id: "040_projects_core",
      context: "projects",
      path: "040_projects_core/up.sql",
      checksum:
        "f40bd14d98f399f0a0cfb6f82a5ac7be31792c74950e597bc90ffe6a6ead3949",
      description:
        "Projects persistence foundation — projects and environments tables with tenant isolation",
    },
    {
      id: "050_identity_security_events",
      context: "identity",
      path: "050_identity_security_events/up.sql",
      checksum:
        "e97f0dc7d4e7f3e246bbdd80f041a64a178949281e30c9e94ceb8a64d9472009",
      description:
        "Identity-owned security-event source facts — pre-organization user activity log",
    },
    {
      id: "060_identity_api_keys",
      context: "identity",
      path: "060_identity_api_keys/up.sql",
      checksum:
        "9adceb6281c2f88449415dceba7f387e16591ffbc115d6199a5efce4acf92aff",
      description:
        "Identity-owned service principals and API keys — org-bound automation actors and credential persistence",
    },
    {
      id: "070_config_settings_flags",
      context: "config",
      path: "070_config_settings_flags/up.sql",
      checksum:
        "0996c9c8e483b1aff84a2b17e4176eaa21316f3c9834070eaee78c23c0b18a48",
      description:
        "Config persistence foundation — scoped settings, feature flags, and secret metadata",
    },
    {
      id: "080_webhooks_core",
      context: "webhooks",
      path: "080_webhooks_core/up.sql",
      checksum:
        "c9157f4836d229b73dd3918b0b090fc776e0ba73727a876e37a2b6c1b098a38a",
      description:
        "Webhook persistence foundation — endpoints, subscriptions, and delivery attempts",
    },
    {
      id: "090_webhooks_delivery",
      context: "webhooks",
      path: "090_webhooks_delivery/up.sql",
      checksum:
        "79ea5500c1e5dff36f70ad6a3f63f4335c1423c4695ca0ac5b60942d6f20cce4",
      description:
        "Webhook delivery runtime — fixes event_id type, adds dispatch cursor and delivery indexes",
    },
    {
      id: "100_metering_foundation",
      context: "metering",
      path: "100_metering_foundation/up.sql",
      checksum:
        "f5448db51935ade1fab8670a27c1104d20b07d0003608550d1749a013f0ac6b9",
      description:
        "Metering persistence foundation — usage records, rollups, quota definitions, and quota violations",
    },
    {
      id: "110_billing_foundation",
      context: "billing",
      path: "110_billing_foundation/up.sql",
      checksum:
        "446e002fada272b2488c745eb855f49685e7f9899297c8df7e39f25ad591e06f",
      description:
        "Billing persistence foundation — provider-neutral plans, billing customers, subscriptions, invoices, and entitlements",
    },
    {
      id: "120_notifications_core",
      context: "notifications",
      path: "120_notifications_core/up.sql",
      checksum:
        "ca99fc52528d2697885776096ee0d0b2b46cab6c18ca37cfc6e46ed4cf0b4d59",
      description:
        "Notifications persistence foundation — preferences, notifications, attempts, suppressions",
    },
    {
      id: "130_webhook_secret_rotation_grace",
      context: "webhooks",
      path: "130_webhook_secret_rotation_grace/up.sql",
      checksum:
        "de5929da0705b34ae3ac94ce978705c857d232997f553ed4abd92996b9ba8134",
      description:
        "Dual-secret rotation window — adds previous_secret_{ciphertext,version,expires_at} for grace-period delivery signing",
    },
    {
      id: "140_support_action_records",
      context: "support",
      path: "140_support_action_records/up.sql",
      checksum:
        "4379358a3692ebc734c1125c3d21c00c023185f42572351d7366f3292388b4b3",
      description:
        "Support persistence foundation — append-only audited support-action ledger owned by the admin-support worker",
    },
    {
      id: "150_entitlement_decision_observations",
      context: "billing",
      path: "150_entitlement_decision_observations/up.sql",
      checksum:
        "51950b97f41b5b03107cf1414a068e5d2a82901331f00687aa647139f40043d5",
      description:
        "Entitlement-decision observability — append-only, counts-only observation table (org × entitlement key × outcome) owned by the billing context",
    },
    {
      id: "160_identity_user_last_org",
      context: "identity",
      path: "160_identity_user_last_org/up.sql",
      checksum:
        "ebfead333c9a5ccfdc782744eef2911ae9c63c70358a8fccecbd8b545a851806",
      description:
        "Per-user last-viewed organization preference (nullable slug hint on identity_users) backing the console's cross-device default landing",
    },
    {
      id: "170_membership_org_parent",
      context: "membership",
      path: "170_membership_org_parent/up.sql",
      checksum:
        "33e280e66b1752832a434fb122d41733e1c325faa443e819a8b402ca63995581",
      description:
        "Optional parent-organization pointer (nullable parent_org_id on membership_organizations) — the dormant seam for the saas-multi-org-billing epic; NULL = standalone, no behavior change",
    },
    {
      id: "180_integrations_foundation",
      context: "integrations",
      path: "180_integrations_foundation/up.sql",
      checksum:
        "f0a65edf90d7d63349628335ca80ddf825555b1686c4873aa4f75ab633b8f2bd",
      description:
        "Integrations persistence foundation (IG0, dormant) — provider-agnostic connections, GitHub installation facts, repo links with branch→environment maps, the durable inbound-delivery inbox, and the encrypted installation-token cache",
    },
    {
      id: "190_integrations_delivery_attribution",
      context: "integrations",
      path: "190_integrations_delivery_attribution/up.sql",
      checksum:
        "b5ffe67f60e3486b9c733146c375341e757145b5d4381475256f1399328d81a0",
      description:
        "Connection pointer on the inbound-delivery inbox (nullable connection_id + partial index) — lets the per-connection delivery log scope precisely; attributed by the IG2 cron drain",
    },
    {
      id: "200_opensplit_ledger",
      context: "projects",
      path: "200_opensplit_ledger/up.sql",
      checksum:
        "cb148a04d90461dec4589faa76f48f7e9157c6a4440cc6bf271d839953ad146e",
      description:
        "OpenSplit expense ledger foundation (OS1) — split_groups, split_group_members, split_expenses, split_expense_payers, split_expense_shares, split_settlements, split_comments, and split_recurring_rules",
    },
    {
      id: "210_opensplit_friends",
      context: "projects",
      path: "210_opensplit_friends/up.sql",
      checksum:
        "afc0164b83406606b2a915e3a6f5acbf55a2a908a32eaaff3f2b41afee0f1d08",
      description:
        "OpenSplit standalone friends — split_friends gives a person a user_id without a shared group",
    },
    {
      id: "220_opensplit_settlement_comments",
      context: "projects",
      path: "220_opensplit_settlement_comments/up.sql",
      checksum:
        "6a0dd1f2615e79b30e2afc1e53ecb145e272c3e53910cddb9d8a9f0314002abf",
      description:
        "OpenSplit payment comments — split_settlement_comments holds comments on recorded settle-ups",
    },
    {
      id: "230_opensplit_expense_history",
      context: "projects",
      path: "230_opensplit_expense_history/up.sql",
      checksum:
        "805debf9ffd052efa07dddc6aa643c0c34d503ad956dfca6176c4b4f7e373d9e",
      description:
        "OpenSplit expense edit history — split_expense_history records field-level diffs per edit",
    },
    {
      id: "240_opensplit_payment_handles",
      context: "projects",
      path: "240_opensplit_payment_handles/up.sql",
      checksum:
        "be629a0d6ea5fc1dc8d91f4dbab02e2654d7a63a351e9e672b39df0d452736b2",
      description:
        "OpenSplit payment handles — split_payment_handles stores a person's UPI ID for one-tap settle up",
    },
    {
      id: "250_identity_delegations",
      context: "identity",
      path: "250_identity_delegations/up.sql",
      checksum:
        "6ef1e09a4f6483177c6f4a28580c18e1a8f7a61aa5129911b4c932a5a3cbb76b",
      description:
        "Delegated tokens for assistants: identity_delegations (id, user_id, client_name 1–80, client_id 1–128 — the MCP client's id, scopes a JSON array of at least one scope name, token_hash the SHA-256 of the token's secret, created_at, last_used_at moved at most hourly, expires_at 90 days after minting or the last rotation, revoked_at), indexed by user and time. Tokens are sps_dlg_<id>.<secret>; the raw token is never stored (ported from Cookpool MC-2)",
    },
    {
      id: "260_identity_delegation_access",
      context: "identity",
      path: "260_identity_delegation_access/up.sql",
      checksum:
        "335541e1d602fbbb4fe743950d10cad40c5caa9891098d19b0a81820d4f08d7f",
      description:
        "Delegations: identity_delegations.granted_scopes (JSON array; the scopes allowed at connect, the ceiling scopes may be changed within; NULL means the same as scopes), so a person can set an assistant to Look only or Add & edit. Additive (ported from Cookpool SE-6)",
    },
    {
      id: "270_identity_user_avatar",
      context: "identity",
      path: "270_identity_user_avatar/up.sql",
      checksum:
        "b9581c0814d7c6d63c8cadccdf9ef40802bf9bca347a60da681d9a5c1ab98a0e",
      description:
        "Profile pictures: identity_users.avatar_url (nullable TEXT; an https URL or a small image data URL, validated in code). Additive",
    },
    {
      id: "280_opensplit_notifications",
      context: "projects",
      path: "280_opensplit_notifications/up.sql",
      checksum:
        "7c6c91b95d1da61b6ccba4fe67b4aa0288cff86b946e6f8b2e01ca734a93c03e",
      description:
        "SplitEco in-app notifications — split_notifications (per recipient user, across orgs, 90-day retention) and split_notification_preferences",
    },
    {
      id: "290_opensplit_bills",
      context: "projects",
      path: "290_opensplit_bills/up.sql",
      checksum:
        "793f0790d67282f7c1940f6ac223ed8373de1d9e535469ff13029a82bd194d51",
      description:
        "SplitEco saved scans — split_bills (per owner user across orgs; scan JSON, image data URL, pending/used with the linked expense)",
    },
    {
      id: "300_opensplit_events",
      context: "projects",
      path: "300_opensplit_events/up.sql",
      checksum:
        "b0956ca12eb7d6dc7194f2ea05af80236f717feba3f2af7a60a453fbec6e7716",
      description:
        "OpenSplit events — split_events tags a group's expenses (split_expenses.event_id) to track a party or trip together",
    },
    {
      id: "310_opensplit_push",
      context: "projects",
      path: "310_opensplit_push/up.sql",
      checksum:
        "027469bdb0a7fdf34f5928297687a807bdc14d6c26ea68901c6d96e73f584e93",
      description:
        "SplitEco Web Push — split_push_subscriptions (per user, one row per browser endpoint)",
    },
    {
      id: "320_opensplit_person_invites",
      context: "projects",
      path: "320_opensplit_person_invites/up.sql",
      checksum:
        "0e79a36552f9c11ccc220745a91ae469228fd33c242a4336f250566f294cb7e8",
      description:
        "SplitEco personal invites — split_person_invites: a code that joins a group as one named person",
    },
    {
      id: "330_opensplit_idempotency",
      context: "projects",
      path: "330_opensplit_idempotency/up.sql",
      checksum:
        "6fa1e4686063fd004cb3cbd4560c0658356d3d077ca3e4e6e580d6242b3d9a36",
      description:
        "SplitEco idempotent writes — split_idempotency replays a write's first response for a repeated Idempotency-Key (24h)",
    },
    {
      id: "335_identity_native_auth_codes",
      context: "identity",
      path: "335_identity_native_auth_codes/up.sql",
      checksum:
        "6108662aaaedaf34972f0254bb3bac30deafe29c4c31ef2829d20d705a3f782f",
      description:
        "Native app sign-in — native_auth_codes holds single-use, PKCE-bound, 60-second codes that hand an OAuth sign-in back to the phone app",
    },
    {
      id: "340_opensplit_bills_r2",
      context: "projects",
      path: "340_opensplit_bills_r2/up.sql",
      checksum:
        "58b924dd68e72406044d10707eda4f6a660a4fc7912d0dc5f83913c776ddd9f8",
      description:
        "SplitEco receipt storage — split_bills.image_key (R2) and image_bytes (per-person 250 MB allowance)",
    },
    {
      id: "350_opensplit_open_splits",
      context: "projects",
      path: "350_opensplit_open_splits/up.sql",
      checksum:
        "1de0951edb762b2d4dc4d21d76bd61fbe07c51792455fb9a5e1e5b6e1a2da19b",
      description:
        "SplitEco open splits — split_expenses.status ('open' | 'finalized'), draft_state_json, finalized_at and finalized_by",
    },
    {
      id: "360_opensplit_expense_source",
      context: "projects",
      path: "360_opensplit_expense_source/up.sql",
      checksum:
        "0937a300a5dc3c91cf26f45f68ecf41d749adb4dcdfd887ccb761ebfcad88da3",
      description:
        "SplitEco expense source — split_expenses.source (partner client id), source_ref and updated_by, indexed on (group_id, source)",
    },
    {
      id: "370_opensplit_native_push",
      context: "projects",
      path: "370_opensplit_native_push/up.sql",
      checksum:
        "201f2d48e07b684f9e652f6a17560abeb5fa042623041cd509778db9199920fd",
      description:
        "SplitEco phone-app push — split_native_push_tokens: one FCM registration token per signed-in phone app",
    },
    {
      id: "380_opensplit_phone_numbers",
      context: "projects",
      path: "380_opensplit_phone_numbers/up.sql",
      checksum:
        "aca4f9848397c41e3cb1ca3e12a0b2392be390fa36b4b9e390aaf8f38d03a4ad",
      description:
        "SplitEco phone numbers — split_phone_numbers (verified, hashed for contact matching, findable switch) and split_phone_codes (WhatsApp codes)",
    },
    {
      id: "390_opensplit_placeholder_phones",
      context: "projects",
      path: "390_opensplit_placeholder_phones/up.sql",
      checksum:
        "1216bd0e3a67bcd199806c975fadbab2a77638ebaf8a637615326c885f8286f0",
      description:
        "SplitEco placeholder phones — split_placeholder_phones: a number for a person with no account, so whoever verifies it joins as them",
    },
    {
      id: "400_opensplit_bill_limits",
      context: "projects",
      path: "400_opensplit_bill_limits/up.sql",
      checksum:
        "31c4d986abe0bbe0cc4304d3c4a15dc16d3afaa8da554cca2e9d9bfe394cd26e",
      description:
        "SplitEco bill limits — split_scan_counts (100 AI scans a day), split_bill_settings (expire unsplit bills) and split_bills.pending_since / expiry_warned_at",
    },
    {
      id: "410_opensplit_recurring_runs",
      context: "projects",
      path: "410_opensplit_recurring_runs/up.sql",
      checksum:
        "2322755d55037b58b1daf10cc15116308a5b06f63ae631a66bfe934635e7672b",
      description:
        "SplitEco repeating expenses — one expense per rule per date (unique index on split_expenses) and split_recurring_rules.anchor_day",
    },
    {
      id: "420_opensplit_nudges",
      context: "projects",
      path: "420_opensplit_nudges/up.sql",
      checksum:
        "db679ac42a62e4925f7c118f53c922174010e0b9eb8e4b64579771c09ad58fdc",
      description:
        "SplitEco settle-up nudges — split_nudges (when the daily job last nudged and last checked each person) and the indexes its balance lookups use",
    },
    {
      id: "430_opensplit_monthly_summaries",
      context: "projects",
      path: "430_opensplit_monthly_summaries/up.sql",
      checksum:
        "fdd57816d803e2d5ca91848e491bad10109e9dd9731c9ccbd7db0577aa53165a",
      description:
        "SplitEco monthly summaries — split_monthly_summaries: who was sent the summary of which month, one row per person per month; and an index on split_expenses.expense_date",
    },
    {
      id: "440_opensplit_budgets",
      context: "projects",
      path: "440_opensplit_budgets/up.sql",
      checksum:
        "6710b6729c42eb59ebc02c11901eb6abbae393d86acc6c547bddf62586684f8b",
      description:
        "SplitEco budgets — split_budgets: a person's monthly limit on their own share, per category or for everything, per currency",
    },
    {
      id: "450_opensplit_ungrouped_splits",
      context: "projects",
      path: "450_opensplit_ungrouped_splits/up.sql",
      checksum:
        "196f036db3ed6292f616bd110bd23af2cebb710828d5d23c709b6ee8f58bec95",
      description:
        "SplitEco splits without a group — indexes on expense shares, expense payers and payments by person, so everyone in such a split can find it",
    },
    {
      id: "460_opensplit_payment_requests",
      context: "projects",
      path: "460_opensplit_payment_requests/up.sql",
      checksum:
        "57f08a8907e6751c252fc65ab7d791c2dfe5d8c19c0fa08eb2279c92c00e2bf8",
      description:
        "SplitEco payment requests — split_payment_requests: what you asked someone without an account to pay, or told them you sent, with the secret code of the link they open",
    },
  ],
};
