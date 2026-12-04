import api from './api';

export type FeedbackStatus = 'new' | 'read' | 'archived';

export interface FeedbackNote {
  receipt: string;
  content: string;
  status: FeedbackStatus;
  date: string;
}

export interface FeedbackSubmitResponse {
  receipt: string;
  message: string;
  anonymous: boolean;
}

export interface FeedbackListResponse {
  notes: FeedbackNote[];
  page: number;
  per_page: number;
  total: number;
  has_more: boolean;
  counts: { total: number; new: number; read: number; archived: number };
}

export async function submitFeedback(payload: { content: string }) {
  const response = await api.post<FeedbackSubmitResponse>('/feedback', payload);
  return response.data;
}

export async function getFeedbackNotes(params: { status: FeedbackStatus | 'all'; page: number; perPage?: number }) {
  const response = await api.get<FeedbackListResponse>('/feedback', {
    params: { status: params.status, page: params.page, per_page: params.perPage ?? 20 },
  });
  return response.data;
}

export async function updateFeedbackStatus(receipt: string, status: FeedbackStatus) {
  const response = await api.patch<{ note: FeedbackNote }>(`/feedback/${receipt}`, { status });
  return response.data.note;
}

export async function deleteFeedbackNote(receipt: string) {
  await api.delete(`/feedback/${receipt}`);
}
