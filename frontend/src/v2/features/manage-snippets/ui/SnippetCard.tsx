import { Link } from 'react-router';
import {
  ActionIcon,
  Anchor,
  Box,
  Checkbox,
  Group,
  Menu,
  Paper,
  Text,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { langMeta } from '../../../shared/theme';
import { relativeDate, snippetUrl } from '../../../shared/lib';
import { DotsIcon } from '../../../shared/ui';
import { type SnippetCardProps } from '..';

/** Карточка сниппета в дашборде: имя, язык, дата, чекбокс, меню (открыть/копировать/удалить). */
export default function SnippetCard({
  snippet,
  username,
  selected,
  onToggleSelect,
  onDelete,
}: SnippetCardProps) {
  const meta = langMeta[snippet.language] ?? {
    label: snippet.language,
    dot: '#adb5bd',
    runnable: false,
  };

  /**
   * Копирует ссылку на сниппет в буфер обмена: короткую, если она есть.
   *
   * У приватного сниппета ссылка есть, но у любого, кроме владельца, она
   * открывается как «не найдено». Раньше кнопка молча сообщала «Ссылка
   * скопирована» — человек отправлял её коллеге и узнавал о проблеме от него.
   */
  const copyLink = async () => {
    const url = snippetUrl({
      shortCode: snippet.shortCode,
      username,
      slug: snippet.slug,
    });
    const isPrivate = snippet.visibility === 'private';
    try {
      await navigator.clipboard.writeText(url);
      notifications.show(
        isPrivate
          ? {
              message:
                'Ссылка скопирована, но сниппет приватный — по ней откроется только у вас. Смените видимость на «По ссылке» или «Публичный».',
              color: 'yellow',
              autoClose: 7000,
            }
          : { message: 'Ссылка скопирована', color: 'blue' },
      );
    } catch {
      notifications.show({
        message: `Не удалось скопировать: ${url}`,
        color: 'red',
      });
    }
  };

  /** Запрашивает подтверждение и вызывает onDelete. */
  const handleDelete = () => {
    // eslint-disable-next-line no-alert
    const confirmed = window.confirm(
      `Удалить сниппет «${snippet.name}»? Это действие необратимо.`,
    );
    if (confirmed) onDelete();
  };

  return (
    <Paper
      withBorder
      radius="lg"
      p="md"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        borderColor: selected ? 'var(--mantine-color-blue-5)' : undefined,
      }}
    >
      <Group justify="space-between" wrap="nowrap" align="flex-start">
        <Group gap={8} wrap="nowrap" style={{ minWidth: 0 }}>
          <Box
            w={10}
            h={10}
            style={{ borderRadius: '50%', background: meta.dot, flexShrink: 0 }}
          />
          <Anchor
            component={Link}
            to={`/editor/${snippet.id}`}
            c="dark.9"
            fw={600}
            ff="monospace"
            fz="md"
            style={{
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {snippet.name}
          </Anchor>
        </Group>
        <Group gap={10} wrap="nowrap">
          <Text c="dimmed" fz="sm">
            {meta.label}
          </Text>
          <Checkbox
            checked={selected}
            onChange={onToggleSelect}
            aria-label={`Выбрать сниппет ${snippet.name}`}
          />
        </Group>
      </Group>

      <Group justify="space-between" mt="auto" wrap="nowrap">
        <Text c="dimmed" fz="sm">
          {relativeDate(snippet.updatedAt ?? snippet.createdAt)}
        </Text>
        <Menu position="bottom-end" width={200} radius="md">
          <Menu.Target>
            <ActionIcon
              variant="subtle"
              color="gray"
              aria-label="Действия со сниппетом"
            >
              <DotsIcon />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Item component={Link} to={`/editor/${snippet.id}`}>
              Открыть
            </Menu.Item>
            <Menu.Item onClick={copyLink}>Копировать ссылку</Menu.Item>
            <Menu.Divider />
            <Menu.Item color="red" onClick={handleDelete}>
              Удалить
            </Menu.Item>
          </Menu.Dropdown>
        </Menu>
      </Group>
    </Paper>
  );
}
