import { createContext, useContext } from "react";

/**
 * The dashboard the current page is shown in: the admin's (/admin — everything) or a Vendor's
 * (/<name>-<id end>, e.g. /jhon-6dd9 — the same pages, only the features the admin gave it, only its own players). Set by
 * AdminLayout; pages use it for their links and to hide what the Vendor can't do. The server checks
 * the same permissions on every request.
 */
export interface Dashboard {
  /** "/admin" or the account's "/<name>-<id end>" — prefix for links between dashboard pages. */
  base: string;
  /** Whose dashboard: the Super Admin's, or a distributor's / sub-distributor's / vendor's. */
  role: "admin" | "distributor" | "sub_distributor" | "vendor";
  /** The Super Admin. */
  isAdmin: boolean;
  /** A distributor / sub-distributor (watches the accounts and players under it). */
  isPartner: boolean;
  /** A vendor (manages its own players). */
  isVendor: boolean;
  /** Always true for the admin; for a Vendor, true when it has one of these permissions. */
  can: (...permissions: string[]) => boolean;
}

export const DashboardContext = createContext<Dashboard>({
  base: "/admin",
  role: "admin",
  isAdmin: true,
  isPartner: false,
  isVendor: false,
  can: () => true,
});

export function useDashboard(): Dashboard {
  return useContext(DashboardContext);
}
