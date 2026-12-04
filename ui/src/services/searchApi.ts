import api from './api';
import type { HubModule } from './hubApi';

export type SearchPostKind = 'post' | 'poll' | 'rating';

export interface SearchItem {
  id: number;
  module: HubModule;
  title: string;
  summary: string;
  category: string;
  snippet: string;
  updated_at: string | null;
}

export interface SearchPost {
  id: number;
  kind: SearchPostKind;
  title: string;
  body: string;
  category: string;
  target_name: string;
  created_at: string | null;
}

export interface SearchResponse {
  q: string;
  items: SearchItem[];
  posts: SearchPost[];
  total: number;
}

export async function searchAll(keyword: string): Promise<SearchResponse> {
  const response = await api.get('/search', { params: { q: keyword } });
  return response.data;
}
