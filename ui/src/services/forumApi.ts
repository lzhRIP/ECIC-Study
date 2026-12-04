import api from './api';

export type ForumKind = 'post' | 'poll' | 'rating';
export type RatingTarget = '老师' | '同学';

export interface ForumOption {
  id: number;
  label: string;
  votes: number;
}

export interface RatingSummary {
  count: number;
  average: number;
  distribution: Record<string, number>;
  my_rating: number | null;
}

export interface ForumPost {
  id: number;
  uid: string;
  kind: ForumKind;
  title: string;
  body: string;
  category: string;
  target_name: string;
  target_type: string;
  anonymous: boolean;
  author_name: string;
  author_id: number | null;
  mine: boolean;
  created_at: string;
  comment_count: number;
  options: ForumOption[];
  total_votes: number;
  my_vote: number | null;
  rating: RatingSummary | null;
}

export interface ForumComment {
  id: number;
  body: string;
  anonymous: boolean;
  author_name: string;
  mine: boolean;
  created_at: string;
}

export interface ForumRating {
  id: number;
  score: number;
  anonymous: boolean;
  author_name: string;
  mine: boolean;
  updated_at: string;
}

export interface RatingList {
  summary: RatingSummary;
  ratings: ForumRating[];
}

export async function getForumPosts(params: { category?: string; kind?: string; q?: string } = {}): Promise<ForumPost[]> {
  const response = await api.get<{ posts: ForumPost[] }>('/forum/posts', { params });
  return response.data.posts;
}

export async function createForumPost(payload: {
  kind: ForumKind;
  title: string;
  body: string;
  category?: string;
  anonymous: boolean;
  options?: string[];
  target_name?: string;
  target_type?: string;
}): Promise<ForumPost> {
  const response = await api.post<{ post: ForumPost }>('/forum/posts', payload);
  return response.data.post;
}

export async function deleteForumPost(postId: number): Promise<void> {
  await api.delete(`/forum/posts/${postId}`);
}

export async function voteForumOption(postId: number, optionId: number): Promise<ForumPost> {
  const response = await api.post<{ post: ForumPost }>(`/forum/posts/${postId}/vote`, { option_id: optionId });
  return response.data.post;
}

export async function getForumComments(postId: number): Promise<ForumComment[]> {
  const response = await api.get<{ comments: ForumComment[] }>(`/forum/posts/${postId}/comments`);
  return response.data.comments;
}

export async function addForumComment(postId: number, body: string, anonymous: boolean): Promise<ForumComment> {
  const response = await api.post<{ comment: ForumComment }>(`/forum/posts/${postId}/comments`, { body, anonymous });
  return response.data.comment;
}

export async function rateForumPost(postId: number, score: number, anonymous: boolean): Promise<ForumPost> {
  const response = await api.post<{ post: ForumPost }>(`/forum/posts/${postId}/rate`, { score, anonymous });
  return response.data.post;
}

export async function cancelForumRating(postId: number): Promise<ForumPost> {
  const response = await api.delete<{ post: ForumPost }>(`/forum/posts/${postId}/rate`);
  return response.data.post;
}

export async function getForumRatings(postId: number): Promise<RatingList> {
  const response = await api.get<RatingList>(`/forum/posts/${postId}/ratings`);
  return response.data;
}
