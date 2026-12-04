import api from './api';

export type HubModule = 'course' | 'competition' | 'club' | 'legacy';
export type HubReaction = 'like' | 'favorite';

export interface HubAuthor {
  id: number;
  username: string;
  name: string;
  nickname: string;
  role: string;
  class_name: string;
  avatar_url: string;
}

export interface HubAttachment {
  id: number;
  original_name: string;
  mime_type: string;
  size: number;
  url: string;
  preview_url: string;
  created_at: string;
}

export interface HubCommentAttachment {
  id: number;
  original_name: string;
  mime_type: string;
  size: number;
  url: string;
  preview_url: string;
}

export interface HubComment {
  id: number;
  body: string;
  author: HubAuthor;
  created_at: string;
  can_delete: boolean;
  attachments?: HubCommentAttachment[];
}

export interface HubItem {
  id: number;
  uid: string;
  module: HubModule;
  title: string;
  summary: string;
  body?: string;
  category: string;
  tags: string[];
  link_url: string;
  metadata: Record<string, string>;
  author: HubAuthor;
  views: number;
  likes: number;
  favorites: number;
  comments_count: number;
  attachments_count: number;
  liked: boolean;
  favorited: boolean;
  is_owner: boolean;
  can_manage: boolean;
  is_pinned: boolean;
  created_at: string;
  updated_at: string;
  attachments?: HubAttachment[];
  comments?: HubComment[];
}

export interface HubListResponse {
  items: HubItem[];
  page: number;
  per_page: number;
  total: number;
  pages: number;
  has_more: boolean;
}

export interface HubStats {
  total: number;
  by_module: Record<HubModule, number>;
  likes: number;
  favorites: number;
  comments: number;
  categories: Record<string, string[]>;
  recent: HubItem[];
  popular: HubItem[];
  my_items: number;
  my_favorites: number;
}

export interface HubItemPayload {
  module: HubModule;
  title: string;
  summary?: string;
  body?: string;
  category?: string;
  tags?: string[];
  link_url?: string;
  metadata?: Record<string, string>;
}

export interface HubListParams {
  module?: HubModule;
  q?: string;
  category?: string;
  tag?: string;
  sort?: 'latest' | 'hot' | 'oldest';
  page?: number;
  per_page?: number;
  mine?: boolean;
  favorites?: boolean;
}

export async function getHubItems(params: HubListParams = {}): Promise<HubListResponse> {
  const response = await api.get('/hub/items', {
    params: {
      ...params,
      mine: params.mine ? 1 : undefined,
      favorites: params.favorites ? 1 : undefined,
    },
  });
  return response.data;
}

export async function getHubItem(itemId: number): Promise<HubItem> {
  const response = await api.get(`/hub/items/${itemId}`);
  return response.data;
}

export async function getHubStats(): Promise<HubStats> {
  const response = await api.get('/hub/stats');
  return response.data;
}

export async function createHubItem(payload: HubItemPayload): Promise<HubItem> {
  const response = await api.post('/hub/items', payload);
  return response.data;
}

export async function updateHubItem(itemId: number, payload: Partial<HubItemPayload>): Promise<HubItem> {
  const response = await api.put(`/hub/items/${itemId}`, payload);
  return response.data;
}

export async function deleteHubItem(itemId: number): Promise<void> {
  await api.delete(`/hub/items/${itemId}`);
}

export async function uploadHubFiles(
  itemId: number,
  files: File[],
  onProgress?: (percent: number) => void,
): Promise<HubAttachment[]> {
  const formData = new FormData();
  files.forEach((file) => formData.append('files', file));
  const response = await api.post(`/hub/items/${itemId}/attachments`, formData, {
    onUploadProgress: (event) => {
      if (onProgress && event.total) {
        onProgress(Math.min(100, Math.round((event.loaded * 100) / event.total)));
      }
    },
  });
  return response.data.attachments;
}

export async function deleteHubAttachment(attachmentId: number): Promise<void> {
  await api.delete(`/hub/attachments/${attachmentId}`);
}

export async function addHubComment(itemId: number, body: string): Promise<HubComment> {
  const response = await api.post(`/hub/items/${itemId}/comments`, { body });
  return response.data;
}

export async function deleteHubComment(commentId: number): Promise<void> {
  await api.delete(`/hub/comments/${commentId}`);
}

export async function uploadCommentFiles(
  commentId: number,
  files: File[],
  onProgress?: (percent: number) => void,
): Promise<HubCommentAttachment[]> {
  const form = new FormData();
  files.forEach((file) => form.append('files', file));
  const response = await api.post(`/hub/comments/${commentId}/attachments`, form, {
    onUploadProgress: (event) => {
      if (onProgress && event.total) {
        onProgress(Math.min(100, Math.round((event.loaded * 100) / event.total)));
      }
    },
  });
  return response.data.attachments;
}

export async function deleteCommentAttachment(attachmentId: number): Promise<void> {
  await api.delete(`/hub/comment-attachments/${attachmentId}`);
}

export async function toggleHubReaction(
  itemId: number,
  reactionType: HubReaction,
): Promise<{ likes: number; favorites: number; liked: boolean; favorited: boolean }> {
  const response = await api.post(`/hub/items/${itemId}/reactions`, { reaction_type: reactionType });
  return response.data;
}
