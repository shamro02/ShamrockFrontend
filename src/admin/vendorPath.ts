/**
 * A staff account's dashboard address (Super Admin, distributor, sub-distributor, vendor): the first 4
 * characters of its username and the last 4 of its account id — e.g. "jhonsmith" with id …6dd9 →
 * "/jhon-6dd9" (pages under it: /jhon-6dd9/users …). An address from before (the full name, /admin, a
 * username that changed) still works: it's sent on to this one (components/RequireAdmin.tsx). The
 * address is no secret — opening it always needs that account's login.
 */
type VendorLike = { id: string; username: string };

/**
 * The staff login pages (pages/StaffLoginPage.tsx) — one form, one address per kind of account, and
 * each lets only its own accounts in (the server checks it: backEnd controllers/authController.ts):
 *   /admin             the Super Admin
 *   /distributors-hub  distributors and sub-distributors
 *   /vendor            vendors
 * Players log in on the home page.
 */
export type StaffPortal = "admin" | "distributors" | "vendor";

export const STAFF_LOGIN_PATHS: Record<StaffPortal, string> = {
  admin: "/admin",
  distributors: "/distributors-hub",
  vendor: "/vendor",
};

/** The login page of an account's role. */
export function portalForRole(role: string | undefined | null): StaffPortal {
  if (role === "admin") return "admin";
  if (role === "distributor" || role === "sub_distributor") return "distributors";
  return "vendor";
}

/** The staff login page at this address, if it is one ("/vendor" → "vendor"). */
export function staffPortalAt(pathname: string): StaffPortal | null {
  const path = pathname.replace(/\/+$/, "") || "/";
  const hit = (Object.keys(STAFF_LOGIN_PATHS) as StaffPortal[]).find((p) => STAFF_LOGIN_PATHS[p] === path);
  return hit ?? null;
}

/** This browser's last staff login page — where a logout or an expired login sends it back to. */
const LAST_PORTAL_KEY = "texas-slots-staff-portal";
export function lastStaffPortal(): StaffPortal {
  try {
    const p = localStorage.getItem(LAST_PORTAL_KEY);
    if (p === "admin" || p === "distributors" || p === "vendor") return p;
  } catch {
    /* private mode */
  }
  return "vendor";
}
export function rememberStaffPortal(portal: StaffPortal) {
  try {
    localStorage.setItem(LAST_PORTAL_KEY, portal);
  } catch {
    /* private mode — the vendor page is used */
  }
}

export function vendorSlug(user: VendorLike): string {
  // (usernames are letters, numbers, dot, dash and underscore — backEnd utils/usernames.ts)
  const name = user.username.slice(0, 4).toLowerCase().replace(/[^a-z0-9_.-]/g, "") || "user";
  return `${name}-${user.id.slice(-4).toLowerCase()}`;
}

export function vendorBase(user: VendorLike): string {
  return `/${vendorSlug(user)}`;
}

/** Looks like a staff dashboard address ("name-1a2b"), not some other page. */
export function looksLikeVendorSlug(segment: string | undefined): boolean {
  return !!segment && /^[A-Za-z0-9_.-]{1,48}-[0-9a-f]{4}$/i.test(segment);
}

/** The first part of a path ("/jhon-6dd9/users" → "jhon-6dd9"). */
export function firstSegment(pathname: string): string {
  try {
    return decodeURIComponent(pathname.split("/")[1] ?? "");
  } catch {
    return pathname.split("/")[1] ?? "";
  }
}

/** A page for staff: their login pages or any dashboard address — never full screen, never turned to
 * landscape, and open during maintenance. */
export function isStaffPage(pathname: string): boolean {
  const first = firstSegment(pathname);
  return Object.values(STAFF_LOGIN_PATHS).includes(`/${first}`) || looksLikeVendorSlug(first);
}
