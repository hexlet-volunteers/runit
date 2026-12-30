import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { notifications } from '@mantine/notifications';

import { useTRPCClient } from '../../../shared/api';
import { createExampleSnippet } from '../api/createExampleSnippet';
import { deleteSnippet } from '../api/deleteSnippet';
import { SNIPPETS_QUERY_KEY } from '../../../entities/snippet';

/**
 * Хук управления выделением, удалением и созданием сниппетов через пример.
 *
 * Идентификатор пользователя не нужен: владельца созданного сниппета
 * определяет сервер по сессии.
 */
export default function useManageSnippets() {
  const navigate = useNavigate();
  const trpc = useTRPCClient();
  const queryClient = useQueryClient();

  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  const deleteMutation = useMutation({
    mutationFn: (id: number) => deleteSnippet(trpc, id),
    onSuccess: (_data, id) => {
      setSelectedIds((prev) => prev.filter((x) => x !== id));
      queryClient.invalidateQueries({ queryKey: SNIPPETS_QUERY_KEY });
      notifications.show({ message: 'Сниппет удалён', color: 'blue' });
    },
    onError: () => {
      notifications.show({
        message: 'Не удалось удалить сниппет',
        color: 'red',
      });
    },
  });

  const createExampleMutation = useMutation({
    mutationFn: (language: string) => createExampleSnippet(trpc, language),
    onSuccess: (created: { id: number }) => {
      queryClient.invalidateQueries({ queryKey: SNIPPETS_QUERY_KEY });
      navigate(`/editor/${created.id}`);
    },
    onError: () => {
      notifications.show({
        message: 'Не удалось создать сниппет',
        color: 'red',
      });
    },
  });

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const clearSelection = () => setSelectedIds([]);

  return {
    deleteMutation,
    createExampleMutation,
    selectedIds,
    clearSelection,
    toggleSelect,
  };
}
