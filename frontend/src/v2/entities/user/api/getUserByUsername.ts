import type { TrpcClient } from '../../../shared/api';

/** Загружает пользователя по username. */
export const getUserByUsername = (trpc: TrpcClient, username: string) =>
  trpc.users.getUserByUsername.query(username);
