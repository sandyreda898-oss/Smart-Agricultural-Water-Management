import { apiRequest } from "./api";

const requestTimeoutMs = 10_000;

export interface ProductReview {
  id: number;
  rating: number;
  comment: string;
  createdAt: string;
  orderId: number;
  customerName?: string;
  productSku?: number;
  productName?: string;
}

export interface ProductReviewSnapshot {
  product: { sku: number; name: string };
  averageRating: number | null;
  reviewCount: number;
  distribution: Record<number, number>;
  reviews: ProductReview[];
  eligibleOrders: { id: number; deliveredAt: string | null }[];
}

export interface FarmerReviewSnapshot {
  products: {
    productSku: number;
    productName: string;
    averageRating: number | null;
    reviewCount: number;
  }[];
  reviews: ProductReview[];
}

export function readProductReviews(sku: number) {
  return apiRequest<ProductReviewSnapshot>(
    `/api/reviews/products/${sku}`,
    {},
    requestTimeoutMs,
  );
}

export function submitProductReview(input: {
  sku: number;
  orderId: number;
  rating: number;
  comment: string;
}) {
  return apiRequest<ProductReviewSnapshot>(
    "/api/reviews",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
    requestTimeoutMs,
  );
}

export function readCustomerReviews() {
  return apiRequest<{ reviews: ProductReview[] }>(
    "/api/reviews/mine",
    {},
    requestTimeoutMs,
  );
}

export function readFarmerReviews() {
  return apiRequest<FarmerReviewSnapshot>(
    "/api/reviews/farmer",
    {},
    requestTimeoutMs,
  );
}
