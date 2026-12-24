/**
 * pb.ts — client HTTP minimal pour `seed:demo` (superuser).
 *
 * Même convention que `3-import-pb.ts` / `reset-dev-passwords.ts` :
 * authentification `_superusers`, base URL résolue par `PB_URL_OVERRIDE`,
 * `PB_URL` puis `http://127.0.0.1:8090`.
 */

import { existsSync, readFileSync } from "fs";

export class PbClient {
  private constructor(
    private readonly baseUrl: string,
    private readonly token: string,
  ) {}

  static async auth(
    baseUrl: string,
    email: string,
    password: string,
  ): Promise<PbClient> {
    const res = await fetch(
      `${baseUrl}/api/collections/_superusers/auth-with-password`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identity: email, password }),
      },
    );
    if (!res.ok) {
      throw new Error(
        `Auth superuser échouée (${res.status}) : ${await res.text()}`,
      );
    }
    const data = (await res.json()) as { token: string };
    return new PbClient(baseUrl, data.token);
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        ...(this.token ? { Authorization: this.token } : {}),
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...((init.headers as Record<string, string> | undefined) ?? {}),
      },
    });
    if (!res.ok) {
      throw new Error(
        `PB ${init.method ?? "GET"} ${path} → ${res.status} : ${await res.text()}`,
      );
    }
    return (res.status === 204 ? null : await res.json()) as T;
  }

  async listAll<T>(collection: string, filter?: string): Promise<T[]> {
    const items: T[] = [];
    let page = 1;
    let totalPages = 1;
    do {
      const params = new URLSearchParams({
        page: String(page),
        perPage: "200",
      });
      if (filter) params.set("filter", filter);
      const data = await this.request<{ items?: T[]; totalPages?: number }>(
        `/api/collections/${collection}/records?${params.toString()}`,
      );
      items.push(...(data.items ?? []));
      totalPages = data.totalPages ?? 1;
      page++;
    } while (page <= totalPages);
    return items;
  }

  async create<T = { id: string }>(
    collection: string,
    body: Record<string, unknown>,
  ): Promise<T> {
    return this.request<T>(`/api/collections/${collection}/records`, {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  async update<T = { id: string }>(
    collection: string,
    id: string,
    body: Record<string, unknown>,
  ): Promise<T> {
    return this.request<T>(`/api/collections/${collection}/records/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    });
  }

  async remove(collection: string, id: string): Promise<void> {
    try {
      await this.request<null>(`/api/collections/${collection}/records/${id}`, {
        method: "DELETE",
      });
    } catch (error) {
      // Un delete déjà appliqué par une cascade n'est pas une erreur.
      if (String((error as Error).message).includes("404")) return;
      throw error;
    }
  }
}

export function loadEnv(file: string): Record<string, string> {
  if (!existsSync(file)) {
    throw new Error(
      `Fichier ${file} introuvable (PB_ADMIN_EMAIL / PB_ADMIN_PASSWORD).`,
    );
  }
  const env: Record<string, string> = {};
  for (const line of readFileSync(file, "utf-8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    env[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
  }
  return env;
}

export function resolveBaseUrl(env: Record<string, string>): string {
  return (
    process.env.PB_URL_OVERRIDE ||
    env.PB_URL ||
    "http://127.0.0.1:8090"
  ).replace(/\/+$/, "");
}

export function assertLocalTarget(baseUrl: string, allowRemote: boolean): void {
  const host = new URL(baseUrl).hostname;
  const local = host === "127.0.0.1" || host === "localhost" || host === "::1";
  if (!local && !allowRemote) {
    throw new Error(
      `Cible non locale (${baseUrl}). Refus par défaut ; utilise --allow-remote si c'est volontaire.`,
    );
  }
}
