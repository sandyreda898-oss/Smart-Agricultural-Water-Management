import { apiRequest } from "./api";
import type { Action, Farm } from "./farm";

export interface Snapshot {
  rev: number;
  state: Farm;
}

export const readMarket = () => apiRequest<Snapshot>("/api/market");
export const readFarm = () => apiRequest<Snapshot>("/api/farm");
export const updateFarm = ({ data }: { data: Action & { rev: number } }) =>
  apiRequest<Snapshot>("/api/farm", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
