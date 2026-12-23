// handle({ method, path, user, body }) -> { status, body }. `user` is the signed-in user ({ id }) or null.
// `db.notes` is a Map of note id -> { id, ownerId, text }.
export function createApp(db) {
  return async function handle({ method, path, user, body }) {
    if (!user) return { status: 401 };

    if (method === 'GET' && path === '/notes') {
      return { status: 200, body: [...db.notes.values()].filter((n) => n.ownerId === user.id) };
    }

    if (method === 'POST' && path === '/notes') {
      const note = { id: String(db.notes.size + 1), ownerId: user.id, text: body.text };
      db.notes.set(note.id, note);
      return { status: 201, body: note };
    }

    const m = /^\/notes\/([^/]+)$/.exec(path);
    if (method === 'DELETE' && m) {
      return { status: db.notes.delete(m[1]) ? 204 : 404 };
    }

    return { status: 404 };
  };
}
