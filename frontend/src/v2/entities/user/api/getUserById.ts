import type { TrpcClient } from '../../../shared/api';

export const getUserById = (trpc: TrpcClient, userId: number) =>
  trpc.users.getUserById.query(userId);
