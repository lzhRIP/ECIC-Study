import api from './api';
import type { HubAuthor, HubCommentAttachment, HubModule } from './hubApi';

export type AdminCommentStatus = 'all' | 'visible' | 'hidden';

export interface AdminCommentItem {
  id: number;
  title: string;
  module: HubModule;
}

export interface AdminComment {
  id: number;
  body: string;
  created_at: string;
  is_hidden: boolean;
  hidden_at: string | null;
  author: HubAuthor;
  item: AdminCommentItem;
  attachments: HubCommentAttachment[];
}

export interface AdminCommentsResponse {
  comments: AdminComment[];
  page: number;
  per_page: number;
  total: number;
  pages: number;
  has_more: boolean;
  counts: {
    total: number;
    visible: number;
    hidden: number;
  };
}

export async function getAdminComments(params: {
  status?: AdminCommentStatus;
  q?: string;
  page?: number;
  per_page?: number;
} = {}): Promise<AdminCommentsResponse> {
  const response = await api.get('/admin/comments', { params });
  return response.data;
}

export async function setAdminCommentHidden(commentId: number, hidden: boolean): Promise<AdminComment> {
  const response = await api.patch(`/admin/comments/${commentId}`, { hidden });
  return response.data.comment;
}

export async function deleteAdminComment(commentId: number): Promise<void> {
  await api.delete(`/admin/comments/${commentId}`);
}
