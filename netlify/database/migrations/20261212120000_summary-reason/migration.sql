-- Why a note fell back to Runway's template (model off, failed, or a number it couldn't back up). Shown on the page.
ALTER TABLE summaries ADD COLUMN reason text;
ALTER TABLE sample_summaries ADD COLUMN reason text;
