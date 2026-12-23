export async function loadProfiles(api, ids, limit = 20) {
  const out = new Array(ids.length);
  let next = 0;
  let failed = false;
  const worker = async () => {
    while (next < ids.length && !failed) {
      const i = next++;
      try {
        out[i] = await api.getProfile(ids[i]);
      } catch (e) {
        failed = true;
        throw e;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, ids.length) }, worker));
  return out;
}
