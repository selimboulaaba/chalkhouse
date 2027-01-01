-- Shoes used to be part of the bottoms and are now sold on their own (catalog.json).
-- Whoever bought or wears a bottom keeps the shoes that came with it.
INSERT INTO owned_cosmetics (user_id, cosmetic, acquired_at)
SELECT user_id, 'shoes:' || substr(cosmetic, length('bottom:') + 1), acquired_at
FROM owned_cosmetics
WHERE cosmetic LIKE 'bottom:%'
ON CONFLICT DO NOTHING;

UPDATE users SET avatar = jsonb_set(avatar, '{shoes}', avatar->'bottom')
WHERE avatar->>'bottom' <> '' AND NOT avatar ? 'shoes';
