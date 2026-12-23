// `api.getProfile(id)` calls the profile service and resolves to { id, name }.
// Resolves to the profiles in the order of `ids`. Rejects when a profile cannot be loaded.
export async function loadProfiles(api, ids) {
  const out = [];
  for (const id of ids) {
    out.push(await api.getProfile(id));
  }
  return out;
}
