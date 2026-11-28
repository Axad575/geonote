// Словари для печатных документов (серверный модуль)
export const printDict = (dict) => ({
  tx: dict.export,
  t: dict.record,
  tp: { ...dict.projects, projectTpl: dict.home.projectName },
  tproj: dict.project,
  tm: dict.settings.team,
  types: dict.home.recordTypesShort,
});
