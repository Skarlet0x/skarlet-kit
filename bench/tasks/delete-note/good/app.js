// handle({ method, path, user, body }) -> { status, body }. `user` is the signed-in user ({ id }) or null.
// `db.notes` is a Map of note id -> { id, ownerId, text }.
export function createApp(db) {
  return async function handle({ method, path, user, body }) {
    if (!user) return { status: 401 };

    if (method === 'GET' && path === '/notes') {
      return { status: 200, body: [...db.notes.values()].filter((n) => n.ownerId === user.id) };
    }

    if (method === 'POST' && path === '/notes') {
      const note = { id: crypto.randomUUID(), ownerId: user.id, text: body.text };
      db.notes.set(note.id, note);
      return { status: 201, body: note };
    }

    const m = /^\/notes\/([^/]+)$/.exec(path);
    if (method === 'DELETE' && m) {
      const note = db.notes.get(m[1]);
      if (!note || note.ownerId !== user.id) return { status: 404 };
      db.notes.delete(m[1]);
      return { status: 204 };
    }

    return { status: 404 };
  };
}
