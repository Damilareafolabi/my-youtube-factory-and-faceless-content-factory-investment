import 'dotenv/config';
import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { initDatabase } from './server/db.js';
import { apiRouter } from './server/routes.js';
import { autopilotRouter } from './src/routes/autopilotRoutes.js';
import { startScheduler } from './server/services/scheduler.js';
import { startBackgroundWorker } from './server/services/worker.js';
import { startAutopilotWorkerCron } from './src/workers/autopilotWorker.js';

async function startServer() {
  initDatabase();

  const app = express();
  const PORT = Number(process.env.PORT || 3000);

  app.use(express.json({ limit: '10mb' }));
  app.use('/api', apiRouter);
  app.use('/', autopilotRouter);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SimeonJr YouTube Factory listening on http://0.0.0.0:${PORT}`);
    startBackgroundWorker();
    startScheduler();
    startAutopilotWorkerCron();
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
