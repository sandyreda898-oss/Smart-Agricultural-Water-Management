import { apiRequest } from "./api";
import type { UserRole } from "./auth";

export type Complaint = {
  id: string;
  userId: string;
  userName: string;
  role: UserRole;
  category: string;
  subject: string;
  message: string;
  priority: "عادية" | "مرتفعة" | "عاجلة";
  status: "مفتوحة" | "قيد المراجعة" | "تم الحل";
  createdAt: string;
};

export type NewComplaint = {
  category: string;
  subject: string;
  message: string;
  priority: Complaint["priority"];
};

export const loadComplaints = async (): Promise<Complaint[]> => {
  const result = await apiRequest<{ complaints: Complaint[] }>("/api/complaints");
  return result.complaints;
};

export async function createComplaint(input: NewComplaint): Promise<Complaint> {
  const result = await apiRequest<{ complaint: Complaint }>("/api/complaints", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  return result.complaint;
}

export async function updateComplaintStatus(
  id: string,
  status: Complaint["status"],
): Promise<Complaint> {
  const result = await apiRequest<{ complaint: Complaint }>(
    `/api/complaints/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    },
  );
  return result.complaint;
}
