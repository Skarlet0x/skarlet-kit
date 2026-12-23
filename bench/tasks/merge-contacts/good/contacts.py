def merge_contacts(rows):
    """Merge contact rows that belong to the same person.

    rows: list of dicts with "email" (str), "name" (str) and "tags" (list of str).
    Rows with the same email, ignoring case and surrounding spaces, are one person.
    Returns one dict per person in order of first appearance. "email" is lower case without
    surrounding spaces, "name" is the first non-empty name, and "tags" holds every distinct tag
    in order of first appearance. The input is not modified.
    """
    people = {}
    for row in rows:
        email = row["email"].strip().lower()
        person = people.setdefault(email, {"name": "", "tags": {}})
        person["name"] = person["name"] or row["name"]
        person["tags"].update(dict.fromkeys(row["tags"]))
    return [{"email": e, "name": p["name"], "tags": list(p["tags"])} for e, p in people.items()]
