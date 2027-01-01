/**
 * Every dashboard feature an admin can give a Vendor (Vendor → Add Vendor). The keys must match
 * the backend's list (backEnd/src/config/vendorPermissions.ts).
 *
 * `siteWide`: the setting changes the game for EVERY player on the site (all Vendors' players),
 * not just the Vendor's own — the form marks these.
 */
export interface VendorPermissionDef {
  key: string;
  label: string;
  description: string;
  siteWide?: boolean;
}

export interface VendorPermissionGroup {
  id: string;
  title: string;
  permissions: VendorPermissionDef[];
  /** Only for this kind of account: "partner" = distributors / sub-distributors, "vendor" = vendors.
   * Unset = everyone. */
  only?: "partner" | "vendor";
}

export const VENDOR_PERMISSION_GROUPS: VendorPermissionGroup[] = [
  {
    id: "dashboard",
    title: "Dashboard",
    permissions: [{ key: "overview.view", label: "Overview", description: "Totals for their own players: players, balances, today's spins" }],
  },
  {
    id: "players",
    title: "Players (their own)",
    permissions: [
      { key: "players.view", label: "View players", description: "Players list and player details" },
      { key: "players.create", label: "Create players", description: "Add new player accounts" },
      { key: "players.edit", label: "Edit players", description: "Change name, email and phone" },
      { key: "players.reset_password", label: "Reset passwords", description: "Give a player a new password" },
      { key: "players.view_password", label: "View passwords", description: "See players' current passwords" },
      { key: "players.disable", label: "Disable / enable players", description: "Block or unblock a player's login" },
      { key: "players.delete", label: "Delete players", description: "Remove player accounts" },
    ],
  },
  {
    id: "money",
    title: "Money",
    permissions: [
      { key: "balance.add", label: "Add money", description: "Add to a player's balance" },
      { key: "balance.remove", label: "Remove money", description: "Take from a player's balance" },
    ],
  },
  {
    id: "reports",
    title: "Reports (their own players)",
    permissions: [
      { key: "earnings.view", label: "Earnings", description: "Wagered, paid out and profit" },
      { key: "transactions.view", label: "Transactions Report", description: "Every Add balance / Redeem with date and time (only their own), with export" },
      { key: "live_feed.view", label: "Live Feed", description: "Spins as they happen" },
      { key: "jackpot_records.view", label: "Jackpot Record", description: "Which of their players won which jackpot (view only — not the Jackpot settings)" },
      { key: "hold_report.view", label: "Hold Report", description: "Game Hold pools, segments, RTP and players vs. their deposit (view only — not the Game Hold settings)" },
    ],
  },
  {
    id: "rewards",
    title: "Rewards (their own players)",
    // only the Super Admin can tick it (ADMIN_GRANT_ONLY_KEYS), and only for a vendor
    only: "vendor",
    permissions: [
      { key: "player_rewards.manage", label: "Reward", description: "Give their own players a reward, paid from their own reward money" },
    ],
  },
  {
    id: "accounts",
    title: "Accounts below them",
    only: "partner",
    permissions: [
      { key: "accounts.create", label: "Create accounts", description: "A distributor: sub-distributors · a sub-distributor: vendors" },
      { key: "accounts.edit", label: "Edit accounts & access", description: "Change their details and dashboard access" },
      { key: "accounts.reset_password", label: "Reset passwords", description: "Give an account a new password" },
      { key: "accounts.view_password", label: "View passwords", description: "See their current passwords" },
      { key: "accounts.disable", label: "Switch on / off", description: "Block or unblock an account's login" },
      { key: "accounts.delete", label: "Delete accounts", description: "Remove accounts (only when nothing is under them)" },
    ],
  },
  {
    id: "messages",
    title: "Messages (their own players)",
    permissions: [{ key: "announcements.manage", label: "Announcements", description: "Post, edit and delete announcements their players see on the home page" }],
  },
  {
    id: "site",
    title: "Site-wide settings (affect every player)",
    // RTP and game settings stay with the Super Admin — never for distributors / sub-distributors
    only: "vendor",
    permissions: [
      { key: "jackpot.manage", label: "Jackpot", description: "Jackpot pools, schedule and winners", siteWide: true },
      { key: "lobby_games.manage", label: "Lobby Games", description: "Show / hide games and their tags", siteWide: true },
      { key: "rtp_control.manage", label: "RTP Control", description: "Paytables and RTP of the games", siteWide: true },
      { key: "general_rtp.manage", label: "General RTP", description: "The site's general RTP setting", siteWide: true },
      { key: "game_rtp.manage", label: "Game RTP pages", description: "Buffalo 777, Sizzling 7s, Shamrock … RTP pages", siteWide: true },
      { key: "tiger_strike.manage", label: "Tiger Strike", description: "Tiger Strike RTP and multipliers", siteWide: true },
    ],
  },
];

export const ALL_VENDOR_PERMISSIONS = VENDOR_PERMISSION_GROUPS.flatMap((g) => g.permissions);

/**
 * Pre-ticked for every new Vendor: the Overview, managing its own players (not viewing their
 * passwords — Super Admin grant only), adding / removing their money, the Transactions Report and the Jackpot
 * Record. Must match the backend's DEFAULT_VENDOR_PERMISSIONS (backEnd/src/config/vendorPermissions.ts).
 */
export const DEFAULT_VENDOR_PERMISSIONS: string[] = [
  "overview.view",
  "players.view",
  "players.create",
  "players.edit",
  "players.reset_password",
  "players.disable",
  "players.delete",
  "balance.add",
  "balance.remove",
  "transactions.view",
  "jackpot_records.view",
];
export const VENDOR_PERMISSION_LABELS: Record<string, string> = Object.fromEntries(
  ALL_VENDOR_PERMISSIONS.map((p) => [p.key, p.label])
);

/** Only the Super Admin may tick these: viewing passwords, Earnings, the Hold Report, Announcements and the site-wide settings
 * (backend ADMIN_GRANT_ONLY_KEYS). A distributor / sub-distributor never sees them in the picker. */
export const ADMIN_GRANT_ONLY_KEYS: string[] = [
  "players.view_password",
  "accounts.view_password",
  "earnings.view",
  "hold_report.view",
  "announcements.manage",
  "player_rewards.manage",
  ...VENDOR_PERMISSION_GROUPS.filter((g) => g.id === "site").flatMap((g) => g.permissions.map((p) => p.key)),
];

/** What a distributor / sub-distributor may ever hold (backend PARTNER_ALLOWED_KEYS): watching
 * what's below it and managing the accounts directly under it — never player actions or money. */
export const PARTNER_ALLOWED_KEYS: string[] = [
  "overview.view",
  "players.view",
  "earnings.view",
  "transactions.view",
  "live_feed.view",
  "jackpot_records.view",
  "hold_report.view",
  "accounts.create",
  "accounts.edit",
  "accounts.reset_password",
  "accounts.view_password",
  "accounts.disable",
  "accounts.delete",
];

/** Super-Admin-only keys still ON for a new distributor / sub-distributor (backend PARTNER_ON_BY_DEFAULT_KEYS):
 * View passwords — of the accounts directly under it only. Only the Super Admin can untick it. */
export const PARTNER_ON_BY_DEFAULT_KEYS: string[] = ["accounts.view_password"];

/** What a distributor / sub-distributor starts with (backend DEFAULT_PARTNER_PERMISSIONS). */
export const DEFAULT_PARTNER_PERMISSIONS: string[] = PARTNER_ALLOWED_KEYS.filter(
  (k) => !ADMIN_GRANT_ONLY_KEYS.includes(k) || PARTNER_ON_BY_DEFAULT_KEYS.includes(k)
);

/**
 * The permission groups to show when giving access to an account of `target`:
 *  - each kind of account has its own list: a vendor never gets "Accounts below them", a
 *    distributor / sub-distributor only PARTNER_ALLOWED_KEYS;
 *  - a parent can give anything on its child's list, whether or not it holds it itself — except
 *    the Super-Admin-only ones (`byAdmin` false hides them; the server keeps what the account has).
 */
export function permissionGroupsFor(target: "partner" | "vendor", byAdmin: boolean): VendorPermissionGroup[] {
  return VENDOR_PERMISSION_GROUPS.filter((g) => !g.only || g.only === target)
    .map((g) => ({
      ...g,
      permissions: g.permissions.filter(
        (p) => (target === "vendor" || PARTNER_ALLOWED_KEYS.includes(p.key)) && (byAdmin || !ADMIN_GRANT_ONLY_KEYS.includes(p.key))
      ),
    }))
    .filter((g) => g.permissions.length > 0);
}
