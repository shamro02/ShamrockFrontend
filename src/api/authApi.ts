import { apiClient } from "./client";

/** user = player · admin = Super Admin (the dashboard) · the staff tree under it: distributor →
 * sub_distributor → vendor (auth/roles.ts). */
export type UserRole = "user" | "admin" | "distributor" | "sub_distributor" | "vendor";

export interface AuthUser {
  id: string;
  email: string | null;
  username: string;
  /** Full name (a Vendor's dashboard address is built from it — admin/vendorPath.ts). */
  fullName?: string | null;
  balance: number;
  role: UserRole;
  /** Vendors: the dashboard features the admin gave them (their dashboard shows only these). */
  permissions?: string[];
  /** profile picture URL, when the account has one */
  avatarUrl?: string | null;
  /** phone number, when one was added */
  phone?: string | null;
  /** when the account was created (ISO date) */
  createdAt?: string | null;
  /** Players: may still change their own password (allowed once; after that the vendor resets it). */
  canChangePassword?: boolean;
}

interface AuthResponse {
  token: string;
  user: AuthUser;
}

// There is no sign-up: accounts are only created from the dashboard (players by their Vendor).

/** identifier: the account's username or email. */
export async function loginRequest(identifier: string, password: string) {
  const { data } = await apiClient.post<AuthResponse>("/api/auth/login", { identifier, password });
  return data;
}

/** A player changes their own password — allowed once (backEnd controllers/passwordController.ts). */
export async function changeMyPasswordRequest(currentPassword: string, newPassword: string, confirmPassword: string) {
  await apiClient.post("/api/users/change-password", { currentPassword, newPassword, confirmPassword });
}

export async function meRequest() {
  const { data } = await apiClient.get<{ user: AuthUser }>("/api/auth/me");
  return data.user;
}
