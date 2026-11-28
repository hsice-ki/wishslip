-- Every list creation looks for an earlier attempt with the same client generated token.
CREATE INDEX lists_edit_token ON lists (edit_token_hash);
