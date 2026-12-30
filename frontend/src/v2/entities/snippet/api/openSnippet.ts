import type { TrpcClient } from '../../../shared/api';
import { useSnippetById } from './useSnippetById';

/**
 * Сниппет для редактора: по id, а если он не отдаётся — по короткому коду из
 * ссылки (см. editorPath).
 *
 * Сначала по id: так открывают свои сниппеты, и доступ владельца не должен
 * зависеть от того, действует ли ещё ссылка.
 */
export const openSnippet = async (
  trpc: TrpcClient,
  snippetId: number,
  shortCode: string | null,
) => {
  try {
    return await useSnippetById(trpc, snippetId);
  } catch (error) {
    if (!shortCode) throw error;
    const shared = await trpc.snippets.getSnippetByShortCode
      .query(shortCode)
      .catch(() => null);
    // Код от другого сниппета доступа к этому не даёт.
    if (shared?.id !== snippetId) throw error;
    return shared;
  }
};
