/**
 * The generated JSON Schemas (`packages/contracts/schemas/*.schema.json`), bundled for client-side
 * validation. Regenerate with `pnpm --filter @chartmaker/contracts gen:schemas`.
 *
 * @packageDocumentation
 */
import type { DefinitionType } from '../definitions/envelope';
import envelopeSchema from '../../schemas/definition-envelope.schema.json';
import chartSchema from '../../schemas/chart.schema.json';
import templateSchema from '../../schemas/template.schema.json';
import dashboardSchema from '../../schemas/dashboard.schema.json';
import reportSchema from '../../schemas/report.schema.json';
import filterSetSchema from '../../schemas/filterSet.schema.json';
import checkProfileSchema from '../../schemas/checkProfile.schema.json';
import scenarioSchema from '../../schemas/scenario.schema.json';
import teamMasterSchema from '../../schemas/teamMaster.schema.json';
import preferencesSchema from '../../schemas/preferences.schema.json';
import themeSchema from '../../schemas/theme.schema.json';
import styleSchema from '../../schemas/style.schema.json';

/** `definition-envelope.schema.json` (draft-07). */
export const ENVELOPE_SCHEMA: object = envelopeSchema;

/** Body schema per definition type (`<type>.schema.json`, draft-07). */
export const BODY_SCHEMAS: Readonly<Record<DefinitionType, object>> = {
  chart: chartSchema,
  template: templateSchema,
  dashboard: dashboardSchema,
  report: reportSchema,
  filterSet: filterSetSchema,
  checkProfile: checkProfileSchema,
  scenario: scenarioSchema,
  teamMaster: teamMasterSchema,
  preferences: preferencesSchema,
  theme: themeSchema,
  style: styleSchema,
};
