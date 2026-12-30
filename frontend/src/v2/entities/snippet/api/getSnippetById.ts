import type { TrpcClient } from '../../../shared/api';

export const getSnippetById = (trpc: TrpcClient, snippetId: number) =>
  trpc.snippets.getSnippetById.query(snippetId as number);
