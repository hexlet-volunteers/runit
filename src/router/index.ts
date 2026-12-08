import { router } from '../context.ts';
import { authRouter } from './authRouter.ts';
import { runnerRouter } from './runnerRouter.ts';
import { snippetRouter } from './snippetRouter.ts';
import { userRouter } from './userRouter.ts';

export const appRouter = router({
  auth: authRouter, // Роутер аутентификации
  users: userRouter, // Роутер для пользователей
  snippets: snippetRouter, // Роутер для сниппетов
  runner: runnerRouter, // Роутер запуска кода
});

export type AppRouter = typeof appRouter;
