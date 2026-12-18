'use strict';

const fs = require('node:fs');
const path = require('node:path');

const distIndexPath = path.resolve(__dirname, '..', 'dist', 'index.js');
if (!fs.existsSync(distIndexPath)) {
  throw new Error('Compiled packages/schemas/dist/index.js not found. Run tsc -b before emit-json-schemas.');
}

const schemasModule = require(distIndexPath);
const outputDir = path.resolve(__dirname, '..', 'schemas');
fs.mkdirSync(outputDir, { recursive: true });

const artifacts = [
  ['postcog.ui.schema.json', schemasModule.POSTCOG_UI_JSON_SCHEMA],
  ['postcog.theme.schema.json', schemasModule.POSTCOG_THEME_JSON_SCHEMA],
  ['postcog.user.schema.json', schemasModule.POSTCOG_USER_JSON_SCHEMA],
  ['postcog.host-context.schema.json', schemasModule.POSTCOG_HOST_CONTEXT_JSON_SCHEMA],
];

for (const [filename, schemaObj] of artifacts) {
  const target = path.join(outputDir, filename);
  fs.writeFileSync(target, JSON.stringify(schemaObj, null, 2) + '\n', 'utf8');
}
