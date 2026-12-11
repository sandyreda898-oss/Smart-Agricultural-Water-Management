import { ApiError, apiRequest } from "./api";

type FavoritesResponse = { productIds: string[]; skus: number[] };
const FAVORITES_REQUEST_TIMEOUT_MS = 10_000;

function favoriteSkus(result: FavoritesResponse): string[] {
  if (
    !result ||
    !Array.isArray(result.productIds) ||
    result.productIds.some((id) => typeof id !== "string" || !id) ||
    !Array.isArray(result.skus) ||
    result.skus.some((sku) => !Number.isSafeInteger(sku) || sku < 0)
  )
    throw new ApiError(
      502,
      "استجاب الخادم ببيانات غير صالحة للمفضلة.",
      "The server returned an invalid favorites response.",
      "invalid_response",
    );
  return result.productIds;
}

export async function readFavorites(): Promise<string[]> {
  const result = await apiRequest<FavoritesResponse>(
    "/api/customer/favorites",
    {},
    FAVORITES_REQUEST_TIMEOUT_MS,
  );
  return favoriteSkus(result);
}

export async function addFavorite(productId: string): Promise<string[]> {
  const result = await apiRequest<FavoritesResponse>(
    "/api/customer/favorites",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ productId }),
    },
    FAVORITES_REQUEST_TIMEOUT_MS,
  );
  return favoriteSkus(result);
}

export async function removeFavorite(productId: string): Promise<string[]> {
  const result = await apiRequest<FavoritesResponse>(
    `/api/customer/favorites/${encodeURIComponent(productId)}`,
    { method: "DELETE" },
    FAVORITES_REQUEST_TIMEOUT_MS,
  );
  return favoriteSkus(result);
}
