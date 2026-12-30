import { TRPCError } from '@trpc/server';
import {
  type AuthenticatedUser,
  adminProcedure,
  isCurrentAdmin,
  protectedProcedure,
  publicProcedure,
  router,
} from '../context.ts';
import {
  createSnippet,
  createSnippetSchema,
  deleteSnippet,
  deleteSnippetSchema,
  generateName,
  getAllSnippets,
  getPublicSnippetsByUsername,
  getPublicSnippetsByUsernameSchema,
  getSnippetById,
  getSnippetByIdSchema,
  getSnippetByShortCode,
  getSnippetByShortCodeSchema,
  getSnippetByUsernameSlug,
  getSnippetByUsernameSlugSchema,
  getSnippetOwnerId,
  getSnippetsByUserId,
  setSnippetVisibility,
  setVisibilitySchema,
  updateSnippet,
  updateSnippetSchema,
} from '../db/snippets.ts';

/**
 * Проверка владения перед изменением сниппета (#792, #346).
 *
 * Возвращаем NOT_FOUND, а не FORBIDDEN: FORBIDDEN подтверждает, что сниппет с
 * таким id существует, и перебором чисел собирается карта чужих сниппетов.
 * Владельцу разница не видна — он всегда попадает в ветку успеха.
 *
 * Сниппет без владельца (userId = null — гостевые записи, см. схему) не
 * редактирует никто, кроме админа: присвоить его себе первым пришедшим нельзя.
 */
async function assertCanEditSnippet(
  viewer: AuthenticatedUser,
  snippetId: number,
): Promise<void> {
  const ownerId = await getSnippetOwnerId(snippetId);

  if (ownerId === undefined) {
    throw new TRPCError({ code: 'NOT_FOUND', message: 'Snippet not found' });
  }

  if (ownerId !== null && ownerId === viewer.id) return;
  if (await isCurrentAdmin(viewer)) return;

  throw new TRPCError({ code: 'NOT_FOUND', message: 'Snippet not found' });
}

export const snippetRouter = router({
  /**
   * Сниппет по id — путь редактора (/editor/:id).
   *
   * Постороннему по id доступен только публичный сниппет. Уровень 'link'
   * означает «открыт тому, кому автор дал ссылку», а id — это последовательное
   * число: пока здесь проверялся лишь 'private', сниппеты «по ссылке»
   * вычитывались перебором /editor/1, /editor/2, … то есть ссылка ничего не
   * защищала. Раздача по ссылке идёт через короткий код
   * (getSnippetByShortCode) — он не перебирается, и этот путь остаётся рабочим.
   */
  getSnippetById: publicProcedure
    .input(getSnippetByIdSchema)
    .query(async ({ input, ctx }) => {
      const snippet = await getSnippetById(input);
      /**
       * Access-токен живёт 15 минут, и после паузы владелец приходит сюда без
       * него. Ответ «не найден» клиент продлевать не станет: человек видел
       * «Сниппет не найден» на своём же сниппете. Поэтому при живой
       * refresh-cookie просим сначала продлить сессию.
       *
       * Ответ одинаков для приватного и несуществующего сниппета — иначе по
       * разнице кодов было бы видно, какие id заняты.
       */
      const canRefresh = !ctx.user && Boolean(ctx.req.cookies?.refreshToken);
      const notFound = canRefresh
        ? new TRPCError({ code: 'UNAUTHORIZED' })
        : new TRPCError({ code: 'NOT_FOUND', message: 'Snippet not found' });

      if (!snippet) {
        throw notFound;
      }

      if (snippet.visibility !== 'public') {
        const canView =
          ctx.user != null &&
          ((snippet.userId !== null && snippet.userId === ctx.user.id) ||
            (await isCurrentAdmin(ctx.user)));

        if (!canView) {
          throw notFound;
        }
      }

      return snippet;
    }),

  /**
   * Просмотр по паре username+slug. Приватные отсекает БД-слой, но владелец
   * должен открывать свой черновик по этому пути — иначе редактор ломается на
   * собственном приватном сниппете.
   */
  //пример запроса: input={"username":"testuser3","slug":"l8740h"}
  getSnippetByUsernameSlug: publicProcedure
    .input(getSnippetByUsernameSlugSchema)
    .query(async ({ input, ctx }) => {
      const snippet = await getSnippetByUsernameSlug(
        input.username,
        input.slug,
        ctx.user?.id,
      );
      if (!snippet) {
        throw new TRPCError({
          code: 'NOT_FOUND',
          message: 'Snippet not found',
        });
      }
      return snippet;
    }),

  /** Служебная выборка всех сниппетов, включая чужие приватные — только админам. */
  getAllSnippets: adminProcedure.query(async () => {
    return await getAllSnippets();
  }),

  /** Свои сниппеты для дашборда — включая приватные. */
  getMySnippets: protectedProcedure.query(async ({ ctx }) => {
    return await getSnippetsByUserId(ctx.user.id);
  }),

  /**
   * Сниппеты пользователя для публичного профиля — без приватных.
   * Профиль обязан ходить сюда, а не в getAllSnippets: иначе посетитель
   * выкачивает все сниппеты сайта и видит чужие приватные.
   */
  getPublicSnippetsByUsername: publicProcedure
    .input(getPublicSnippetsByUsernameSchema)
    .query(async ({ input }) => {
      return await getPublicSnippetsByUsername(input.username);
    }),

  /** Владелец берётся из сессии: создать сниппет от чужого имени нельзя. */
  createSnippet: protectedProcedure
    .input(createSnippetSchema)
    .mutation(async ({ input, ctx }) => {
      return await createSnippet({ ...input, userId: ctx.user.id });
    }),

  updateSnippet: protectedProcedure
    .input(updateSnippetSchema)
    .mutation(async ({ input, ctx }) => {
      const { id, ...updates } = input;
      await assertCanEditSnippet(ctx.user, id);

      return await updateSnippet(id, updates);
    }),

  deleteSnippet: protectedProcedure
    .input(deleteSnippetSchema)
    .mutation(async ({ input, ctx }) => {
      await assertCanEditSnippet(ctx.user, input.id);

      const success = await deleteSnippet(input.id);
      if (!success) {
        throw new TRPCError({
          code: 'NOT_FOUND',
          message: 'Snippet not found',
        });
      }

      return { success: true, id: input.id };
    }),

  /** Сниппет по короткой ссылке /s/:code. Приватные не отдаются. */
  getSnippetByShortCode: publicProcedure
    .input(getSnippetByShortCodeSchema)
    .query(async ({ input }) => {
      const snippet = await getSnippetByShortCode(input);
      if (!snippet) {
        throw new TRPCError({
          code: 'NOT_FOUND',
          message: 'Snippet not found',
        });
      }
      return snippet;
    }),

  /** Публикация и снятие публикации — только своего сниппета. */
  setVisibility: protectedProcedure
    .input(setVisibilitySchema)
    .mutation(async ({ input, ctx }) => {
      await assertCanEditSnippet(ctx.user, input.id);

      return await setSnippetVisibility(input.id, input.visibility);
    }),

  generateSnippetName: publicProcedure.query(() => {
    return { name: generateName() };
  }),
});
