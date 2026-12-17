/**
 * A staff account's dashboard address (Super Admin, distributor, sub-distributor, vendor): the first 4
 * characters of its username and the last 4 of its account id — e.g. "jhonsmith" with id …6dd9 →
 * "/jhon-6dd9" (pages under it: /jhon-6dd9/users …). An address from before (the full name, /admin, a
 * username that changed) still works: it's sent on to this one (components/RequireAdmin.tsx). The
 * address is no secret — opening it always needs that account's login.
 */
type VendorLike = { id: string; username: string };

/** The staff login page — the link given to the Super Admin, distributors, sub-distributors and
 * vendors (pages/StaffLoginPage.tsx). Players log in on the home page. */
export const STAFF_LOGIN_PATH = "/dashboard";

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

/** A page for staff: their login page or any dashboard address — never full screen, never turned to
 * landscape, and open during maintenance. */
export function isStaffPage(pathname: string): boolean {
  const first = firstSegment(pathname);
  return `/${first}` === STAFF_LOGIN_PATH || first === "admin" || looksLikeVendorSlug(first);
}
