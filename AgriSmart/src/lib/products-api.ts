import { apiRequest } from "./api";
import type { ProductApprovalStatus } from "./product-catalog";

export type MarketProduct = {
  id: string;
  sku: number;
  name: string;
  description: string;
  image: string;
  location: string;
  price: number;
  quantity: number;
  stock: number;
  unit: string;
  minimumOrder: number;
  brandVariety: string;
  condition: string;
  specifications: string;
  categoryId: string;
  categoryAr: string;
  categoryEn: string;
  subcategoryId: string;
  subcategoryAr: string;
  subcategoryEn: string;
  rootCategoryId: string;
  rootCategoryAr: string;
  rootCategoryEn: string;
  ownerId: string | null;
  ownerName: string;
  approvalStatus: ProductApprovalStatus;
  approvalFeedback: string;
  active: boolean;
  purchasable?: boolean;
  createdAt: string;
  updatedAt: string;
};

export type ProductCategory = {
  id: string;
  parentId: string | null;
  nameAr: string;
  nameEn: string;
  units: string[];
};

export type ProductUnitOption = {
  id: string;
  ar: string;
  en: string;
  precision: number;
};

export type ProductInput = {
  name: string;
  description: string;
  rootCategoryId: string;
  categoryId: string;
  subcategoryId: string;
  price: number;
  quantity: number;
  minimumOrder: number;
  unit: string;
  imageData?: string;
  location?: string;
  brandVariety?: string;
  condition?: string;
  specifications?: string;
};

export const readProductCategories = () =>
  apiRequest<{ categories: ProductCategory[]; units: ProductUnitOption[] }>(
    "/api/product-categories",
  );

export const readFarmerProducts = () =>
  apiRequest<{ products: MarketProduct[] }>("/api/farmer/products");

export const createFarmerProduct = (input: ProductInput) =>
  apiRequest<{ product: MarketProduct }>("/api/farmer/products", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });

export const updateFarmerProduct = (
  id: string,
  input: ProductInput & { active: boolean; resubmit?: boolean },
) =>
  apiRequest<{ product: MarketProduct }>(
    `/api/farmer/products/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
  );

export const readAdminProducts = () =>
  apiRequest<{ products: MarketProduct[] }>("/api/admin/products");

export const reviewProduct = async (
  id: string,
  status: ProductApprovalStatus,
  feedback = "",
) => {
  const result = await apiRequest<{ product: MarketProduct }>(
    `/api/admin/products/${encodeURIComponent(id)}/review`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status, feedback }),
    },
  );
  if (typeof BroadcastChannel !== "undefined") {
    try {
      const channel = new BroadcastChannel("agrismart-marketplace");
      channel.postMessage("products-changed");
      channel.close();
    } catch (error) {
      console.warn("Could not notify marketplace tabs about a product review.", error);
    }
  }
  return result;
};

export const addProductCategory = (input: {
  parentId: string;
  nameAr: string;
  nameEn: string;
  units: string[];
}) =>
  apiRequest<{ categories: ProductCategory[]; units: ProductUnitOption[] }>(
    "/api/admin/product-categories",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
  );
