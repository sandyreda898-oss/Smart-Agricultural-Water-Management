import { apiRequest } from "./api";

export type UserRole = "farmer" | "customer" | "driver" | "admin";
export type AppUser = {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  phone?: string;
};
export type RegistrationInput = {
  name: string;
  email: string;
  password: string;
  role: Exclude<UserRole, "admin">;
  phone?: string;
};

export async function readAuthConfig(): Promise<{ demoEnabled: boolean }> {
  return apiRequest("/api/auth/config");
}

export async function authenticate(
  email: string,
  password: string,
): Promise<AppUser> {
  const result = await apiRequest<{ user: AppUser }>("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  return result.user;
}

export async function authenticateDemo(role: UserRole): Promise<AppUser> {
  const result = await apiRequest<{ user: AppUser }>("/api/auth/demo-login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ role }),
  });
  return result.user;
}

export async function registerUser(input: RegistrationInput): Promise<AppUser> {
  const result = await apiRequest<{ user: AppUser }>("/api/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  return result.user;
}

export function readSession(): Promise<{ user: AppUser | null; expired: boolean }> {
  return apiRequest("/api/auth/me");
}

export async function logout(): Promise<void> {
  await apiRequest<{ ok: boolean }>("/api/auth/logout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
}
