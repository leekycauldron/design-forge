'use strict';

// Plain-function core. The Express routes are thin adapters over these; a
// future MCP server adapter wraps the same functions.
module.exports = {
  inspectFiles: require('./inspect/inspect').inspectFiles,
  loadDesignSystem: require('./inspect/inspect').loadDesignSystem,
  listDesignSystems: require('./inspect/inspect').listDesignSystems,
  generateGuidelines: require('./inspect/guidelines').generateGuidelines,
  generateVisual: require('./generate/generator').generateVisual,
  renderVisual: require('./render/renderer').renderVisual,
  runPipeline: require('./pipeline').runPipeline,
};
