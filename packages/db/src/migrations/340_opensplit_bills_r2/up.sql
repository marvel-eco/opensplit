-- 340_opensplit_bills_r2: receipt photos move from D1 to R2 (RS epic).
--
-- Context: projects
-- Epic: opensplit-receipt-storage
--
-- image_key is the photo's R2 key (bills/{owner_user_id}/{id}); while it is
-- NULL the photo is still the base64 data URL in image (rows saved before
-- this, until the admin move copies them and empties image). image_bytes is
-- the decoded photo size, summed per owner for the 250 MB storage allowance;
-- existing rows get it from their data URL here.

ALTER TABLE split_bills ADD COLUMN image_key TEXT;
ALTER TABLE split_bills ADD COLUMN image_bytes INTEGER NOT NULL DEFAULT 0;

UPDATE split_bills
   SET image_bytes = CAST((length(image) - instr(image, ',')) * 3 / 4 AS INTEGER)
 WHERE image_bytes = 0 AND image <> '';
