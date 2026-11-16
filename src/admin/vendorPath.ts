/**
 * A Vendor's dashboard address: its full name and the last 4 characters of its account id —
 * e.g. the Vendor "jhon" with id …6dd9 → "/jhon-6dd9", "John Smith" → "/john-smith-6dd9" (pages
 * under it: /jhon-6dd9/users …). The name is made address-friendly (lower case, spaces → dashes,
 * other characters dropped); a Vendor without a name uses its username. The last 4 id characters
 * keep two Vendors with the same name apart. When the name changes, the address follows (an old
 * address redirects — components/RequireAdmin.tsx).
 */
type VendorLike = { id: string; username: string; fullName?: string | null };

function nameSlug(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "") // é → e
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "");
}

export function vendorSlug(user: VendorLike): string {
  const name = nameSlug(user.fullName ?? "") || nameSlug(user.username) || "vendor";
  return `${name}-${user.id.slice(-4).toLowerCase()}`;
}

export function vendorBase(user: VendorLike): string {
  return `/${vendorSlug(user)}`;
}

/** Looks like a Vendor dashboard address ("name-1a2b"), not some other page. */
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
