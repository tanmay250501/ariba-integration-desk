export const defaults = Object.freeze({
  siteName: 'Ariba Integration Desk',
  brand: 'Integration Desk',
  workspaceLabel: 'SAP Ariba workspace',
  overviewTitle: 'Integration workspace.',
  overviewDescription: 'Manage integration issues, transport requests, and go-live readiness for {project}.'
});

export async function readCopy(client) {
  const { data, error } = await client.from('ariba_site_copy').select('key,value');
  if (error) throw error;
  return { ...defaults, ...Object.fromEntries(data.map(row => [row.key, row.value])) };
}

export function applyCopy(copy) {
  document.title = copy.siteName;
  const brand = document.querySelector('#workspace-brand');
  if (brand) brand.textContent = copy.brand;
  const label = document.querySelector('#workspace-label');
  if (label) label.textContent = copy.workspaceLabel;
  const heading = document.querySelector('#account-title');
  if (heading) heading.textContent = copy.siteName;
  const overviewTitle = document.querySelector('#overview-title');
  if (overviewTitle && copy.overviewTitle !== defaults.overviewTitle) overviewTitle.textContent = copy.overviewTitle;
  const description = document.querySelector('#overview-description');
  if (description) description.textContent = copy.overviewDescription.replaceAll('{project}', description.dataset.project);
}
