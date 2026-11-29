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
      { key: "balance_report.view", label: "Balance Report", description: "Every balance change, with export" },
      { key: "live_feed.view", label: "Live Feed", description: "Spins as they happen" },
    ],
  },
  {
    id: "game",
    title: "Game control (their own players)",
    permissions: [{ key: "force_outcome.manage", label: "Force Outcome", description: "Set the result of a player's next spin" }],
  },
  {
    id: "messages",
    title: "Messages (their own players)",
    permissions: [{ key: "announcements.manage", label: "Announcements", description: "Post, edit and delete announcements their players see on the home page" }],
  },
  {
    id: "site",
    title: "Site-wide settings (affect every player)",
    permissions: [
      { key: "jackpot.manage", label: "Jackpot", description: "Jackpot pools, schedule and winners", siteWide: true },
      { key: "lobby_games.manage", label: "Lobby Games", description: "Show / hide games and their tags", siteWide: true },
      { key: "rtp_control.manage", label: "RTP Control", description: "Paytables and RTP of the games", siteWide: true },
      { key: "general_rtp.manage", label: "General RTP", description: "The site's general RTP setting", siteWide: true },
      { key: "game_rtp.manage", label: "Game RTP pages", description: "Buffalo 777, Sizzling 7s, Shamrock … RTP pages", siteWide: true },
      { key: "fish_game.manage", label: "Fish Game", description: "Fish game RTP and multipliers", siteWide: true },
    ],
  },
];

export const ALL_VENDOR_PERMISSIONS = VENDOR_PERMISSION_GROUPS.flatMap((g) => g.permissions);

/**
 * Pre-ticked for every new Vendor (the same access as the "jhonsmith" Vendor): the Overview,
 * managing its own players, and adding / removing their money. Must match the backend's
 * DEFAULT_VENDOR_PERMISSIONS (backEnd/src/config/vendorPermissions.ts).
 */
export const DEFAULT_VENDOR_PERMISSIONS: string[] = [
  "overview.view",
  "players.view",
  "players.create",
  "players.edit",
  "players.reset_password",
  "players.view_password",
  "players.disable",
  "players.delete",
  "balance.add",
  "balance.remove",
  "announcements.manage",
];
export const VENDOR_PERMISSION_LABELS: Record<string, string> = Object.fromEntries(
  ALL_VENDOR_PERMISSIONS.map((p) => [p.key, p.label])
);
