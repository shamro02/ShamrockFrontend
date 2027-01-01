import { apiClient } from "./client";

/** user = player · admin = Super Admin (the dashboard) · the staff tree under it: distributor →
 * sub_distributor → vendor (auth/roles.ts). */
export type UserRole = "user" | "admin" | "distributor" | "sub_distributor" | "vendor";

export interface AuthUser {
  id: string;
  email: string | null;
  username: string;
  /** Full name, when one was given. */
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

/** The code typed with a login (a Vendor logging in again after inactivity — getCaptchaRequest). */
export interface CaptchaAnswer {
  id: string;
  code: string;
}

/** Which login form: the players' (home page) or a staff one — /admin (Super Admin), /distributors-hub
 * (distributors, sub-distributors), /vendor (vendors). The server refuses an account on any other. */
export type LoginPortal = "player" | "admin" | "distributors" | "vendor";

/** identifier: the account's username or email. */
export async function loginRequest(identifier: string, password: string, portal: LoginPortal, captcha?: CaptchaAnswer) {
  const { data } = await apiClient.post<AuthResponse>("/api/auth/login", {
    identifier,
    password,
    portal,
    ...(captcha ? { captchaId: captcha.id, captchaCode: captcha.code } : {}),
  });
  return data;
}

/** A new code to type (its id) and its picture (an SVG document) — backEnd services/captcha.ts. */
export async function getCaptchaRequest() {
  const { data } = await apiClient.get<{ id: string; svg: string }>("/api/auth/captcha", { timeout: 10_000 });
  return data;
}

/** A Vendor's browser saw 60 minutes without activity: the server logs the account out now. */
export async function idleLockRequest() {
  await apiClient.post("/api/auth/idle-lock", null, { timeout: 10_000 });
}

/** A player changes their own password — allowed once (backEnd controllers/passwordController.ts). */
export async function changeMyPasswordRequest(currentPassword: string, newPassword: string, confirmPassword: string) {
  await apiClient.post("/api/users/change-password", { currentPassword, newPassword, confirmPassword });
}

export async function meRequest() {
  const { data } = await apiClient.get<{ user: AuthUser }>("/api/auth/me");
  return data.user;
}
