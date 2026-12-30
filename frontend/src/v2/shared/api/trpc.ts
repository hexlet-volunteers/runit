import { createTRPCContext } from '@trpc/tanstack-react-query';
import type { AppRouter } from '../../../../../src/router/index';

export const { useTRPC, TRPCProvider, useTRPCClient } =
  createTRPCContext<AppRouter>();

export type TrpcClient = ReturnType<typeof useTRPCClient>;
