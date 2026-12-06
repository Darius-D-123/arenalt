import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { config } from './config';
import { errorHandler, notFoundHandler } from './middleware/error';
import { healthRouter } from './routes/health.routes';
import { authRouter } from './routes/auth.routes';
import { usersRouter } from './routes/users.routes';
import { gamesRouter } from './routes/games.routes';
import { adminRouter } from './routes/admin.routes';
import { teamsRouter } from './routes/teams.routes';
import { invitationsRouter } from './routes/invitations.routes';
import { tournamentsRouter } from './routes/tournaments.routes';
import { matchesRouter } from './routes/matches.routes';
import { commentsRouter } from './routes/comments.routes';
import { meRouter } from './routes/me.routes';
import { leaderboardsRouter, statsRouter } from './routes/leaderboards.routes';
import { searchRouter } from './routes/search.routes';
import { reportsRouter } from './routes/reports.routes';
import { eventsRouter } from './routes/events.routes';
import { docsRouter } from './routes/docs.routes';

export function createApp() {
  const app = express();

  app.set('trust proxy', true);
  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(cors({ origin: config.corsOrigin, credentials: true, exposedHeaders: ['X-Cache'] }));
  app.use(express.json({ limit: '1mb' }));
  if (config.env !== 'test') app.use(morgan('dev'));

  app.use('/api/health', healthRouter);
  app.use('/api', docsRouter);

  const v1 = express.Router();
  v1.use('/auth', authRouter);
  v1.use('/users', usersRouter);
  v1.use('/games', gamesRouter);
  v1.use('/admin', adminRouter);
  v1.use('/teams', teamsRouter);
  v1.use('/invitations', invitationsRouter);
  v1.use('/tournaments', tournamentsRouter);
  v1.use('/matches', matchesRouter);
  v1.use('/comments', commentsRouter);
  v1.use('/me', meRouter);
  v1.use('/leaderboards', leaderboardsRouter);
  v1.use('/stats', statsRouter);
  v1.use('/search', searchRouter);
  v1.use('/reports', reportsRouter);
  v1.use('/events', eventsRouter);
  app.use('/api/v1', v1);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
