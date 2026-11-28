import { app } from './app';
import type { Env } from './env';
import { runDailyJob } from './lifecycle';

export default {
  fetch: app.fetch,
  async scheduled(controller, env) {
    await runDailyJob(env.DB, new Date(controller.scheduledTime));
  },
} satisfies ExportedHandler<Env>;
