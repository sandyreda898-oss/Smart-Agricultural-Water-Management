import { currentLanguage } from "./language";

type ErrorPayload = { error?: string; errorEn?: string; code?: string };

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly errorAr: string,
    readonly errorEn: string,
    readonly code = "",
  ) {
    super(currentLanguage() === "en" ? errorEn : errorAr);
    this.name = "ApiError";
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  timeoutMs?: number,
): Promise<T> {
  const controller = timeoutMs === undefined ? undefined : new AbortController();
  const timeoutId =
    timeoutMs === undefined
      ? undefined
      : setTimeout(() => controller?.abort(), timeoutMs);

  try {
    let response: Response;
    try {
      response = await fetch(path, {
        ...options,
        ...(controller ? { signal: controller.signal } : {}),
        credentials: "same-origin",
        cache: "no-store",
      });
    } catch {
      if (controller?.signal.aborted)
        throw new ApiError(
          0,
          "استغرق الطلب وقتًا أطول من المتوقع. أعد المحاولة.",
          "The request timed out. Please try again.",
          "request_timeout",
        );
      throw new ApiError(
        0,
        "تعذّر الاتصال بالخادم. تحقق من الاتصال وحاول مجددًا.",
        "Could not connect to the server. Check your connection and try again.",
        "network_error",
      );
    }

    let result: T & ErrorPayload;
    try {
      result = (await response.json()) as T & ErrorPayload;
    } catch {
      if (controller?.signal.aborted)
        throw new ApiError(
          0,
          "استغرق الطلب وقتًا أطول من المتوقع. أعد المحاولة.",
          "The request timed out. Please try again.",
          "request_timeout",
        );
      result = {} as T & ErrorPayload;
    }
    if (!response.ok)
      throw new ApiError(
        response.status,
        result.error || "لم نتمكن من إكمال العملية. حاول مرة أخرى، وإذا استمرت المشكلة فتواصل مع الدعم.",
        result.errorEn || "We could not complete this action. Please try again, or contact support if it continues.",
        result.code,
      );
    return result;
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
  }
}

export function isSessionExpired(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401;
}

export function localizedApiError(error: unknown): string {
  if (error instanceof ApiError)
    return currentLanguage() === "en" ? error.errorEn : error.errorAr;
  return currentLanguage() === "en"
    ? "Something went wrong. Please try again."
    : "حدث خطأ. حاول مرة أخرى.";
}
