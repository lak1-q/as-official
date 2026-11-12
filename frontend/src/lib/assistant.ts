import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import { api } from "./api";

export type MaterialBrief = {
  id: number;
  topic: string;
  title: string;
  created_at: string;
  completed: boolean;
};

export type Material = MaterialBrief & {
  summary: { heading: string; body: string; source_ids: string[] }[];
  sources: { id: string; kind: "local" | "web"; title: string; url: string }[];
  questions: {
    prompt: string;
    options: string[];
    source_ids: string[];
    correct_index?: number;
    explanation?: string;
  }[];
  review: { answers: number[]; correct: number; total: number } | null;
};

export const assistantStatusQuery = queryOptions({
  queryKey: ["assistant", "status"],
  queryFn: () => api<{ configured: boolean }>("/assistant/status"),
});

export const assistantHistoryQuery = infiniteQueryOptions({
  queryKey: ["assistant", "history"],
  initialPageParam: null as number | null,
  queryFn: ({ pageParam }) =>
    api<{ items: MaterialBrief[]; next_before: number | null }>(
      `/assistant/materials${pageParam ? `?before=${pageParam}` : ""}`,
    ),
  getNextPageParam: (page) => page.next_before ?? undefined,
});

export const assistantMaterialQuery = (id: number | null) => queryOptions({
  queryKey: ["assistant", "material", id],
  queryFn: () => api<Material>(`/assistant/materials/${id}`),
  enabled: id !== null,
});

export const generateMaterial = (topic: string) =>
  api<Material>("/assistant/materials", { method: "POST", body: { topic } });

export const gradeQuiz = (id: number, answers: number[]) =>
  api<Material>(`/assistant/materials/${id}/quiz`, { method: "POST", body: { answers } });
