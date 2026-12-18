BEGIN;
ALTER TABLE "properties" ADD COLUMN "supplyNumbers" JSONB NOT NULL DEFAULT '{}';

-- Keep each service's latest non-empty number, including leading zeroes.
WITH latest AS (
  SELECT DISTINCT ON (c."propertyId", s.key) c."propertyId", s.key, btrim(s.value) AS number
  FROM contracts c
  CROSS JOIN LATERAL jsonb_each_text(
    CASE WHEN jsonb_typeof(c.settings->'supplyNumbers') = 'object'
      THEN c.settings->'supplyNumbers' ELSE '{}'::jsonb END
  ) s
  WHERE s.key IN ('water', 'electricity', 'gas') AND btrim(s.value) <> ''
  ORDER BY c."propertyId", s.key, c."updatedAt" DESC, c.id
), grouped AS (
  SELECT "propertyId", jsonb_object_agg(key, number) AS numbers FROM latest GROUP BY "propertyId"
)
UPDATE properties p SET "supplyNumbers" = g.numbers FROM grouped g WHERE p.id = g."propertyId";
COMMIT;
