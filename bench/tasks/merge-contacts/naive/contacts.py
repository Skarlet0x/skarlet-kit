def merge_contacts(rows):
    """Merge contact rows that belong to the same person.

    rows: list of dicts with "email" (str), "name" (str) and "tags" (list of str).
    Rows with the same email, ignoring case and surrounding spaces, are one person.
    Returns one dict per person in order of first appearance. "email" is lower case without
    surrounding spaces, "name" is the first non-empty name, and "tags" holds every distinct tag
    in order of first appearance. The input is not modified.
    """
    out = []
    for row in rows:
        email = row["email"].strip().lower()
        found = None
        for person in out:
            if person["email"] == email:
                found = person
        if found is None:
            found = {"email": email, "name": "", "tags": []}
            out.append(found)
        found["name"] = found["name"] or row["name"]
        for tag in row["tags"]:
            if tag not in found["tags"]:
                found["tags"].append(tag)
    return out
