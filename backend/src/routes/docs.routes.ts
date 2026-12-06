import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import swaggerUi from 'swagger-ui-express';
import YAML from 'yaml';

/** API dokumentacija: Swagger UI adresu /api/docs ir specifikacija /api/openapi.json */
export const docsRouter = Router();

// backend/openapi.yaml (veikia tiek iš src/, tiek iš dist/)
const specPath = path.resolve(__dirname, '../../openapi.yaml');
const spec = YAML.parse(fs.readFileSync(specPath, 'utf8'));

docsRouter.get('/openapi.json', (_req, res) => {
  res.json(spec);
});

docsRouter.use('/docs', swaggerUi.serve, swaggerUi.setup(spec, { customSiteTitle: 'ArenaLT API' }));
