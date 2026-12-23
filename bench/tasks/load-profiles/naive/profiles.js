export async function loadProfiles(api, ids) {
  return Promise.all(ids.map((id) => api.getProfile(id)));
}
