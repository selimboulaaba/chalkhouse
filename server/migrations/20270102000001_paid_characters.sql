-- The best characters are now sold in the shop (catalog.json). Until now every character was free,
-- so players wearing one of those go back to a free one, which the web app picks.
UPDATE users SET avatar = avatar - 'character'
WHERE avatar->>'character' IN
    ('explorer-m', 'explorer-w', 'punk-m', 'punk-w', 'suit-m', 'suit-w', 'scifi-w', 'witch-w', 'king-m');
