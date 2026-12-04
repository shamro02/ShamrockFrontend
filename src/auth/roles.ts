import type { UserRole } from "../api/authApi";

/**
 * The staff tree: Super Admin → distributor → sub-distributor → vendor → player.
 * Every staff account below the Super Admin has its own dashboard at /<name>-<last 4 of its id>
 * (admin/vendorPath.ts) — the same pages, only the features it was given, only what's under it.
 */
export type SubStaffRole = "distributor" | "sub_distributor" | "vendor";

/** Distributors and sub-distributors: they watch (and manage) the accounts under them. */
export const isPartnerRole = (role: UserRole | string | undefined | null): role is "distributor" | "sub_distributor" =>
  role === "distributor" || role === "sub_distributor";

/** A staff account with its own dashboard (/<name>-<id end>): distributor, sub-distributor, vendor. */
export const hasOwnDashboard = (role: UserRole | string | undefined | null): role is SubStaffRole =>
  role === "vendor" || isPartnerRole(role);

/** Any dashboard user: the Super Admin or a staff account below it. */
export const isStaffRole = (role: UserRole | string | undefined | null): boolean => role === "admin" || hasOwnDashboard(role);

export const ROLE_LABELS: Record<string, string> = {
  admin: "Super Admin",
  distributor: "Distributor",
  sub_distributor: "Sub-distributor",
  vendor: "Vendor",
  user: "Player",
};
