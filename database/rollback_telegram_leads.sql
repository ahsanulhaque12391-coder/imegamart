-- Rollback for the checkout-lead + Telegram addition (release after immbd02).
-- Run ONLY after reverting the code, and only if you want the data gone:
-- it removes drafts, lead follow-up notes and Telegram delivery history.
-- It touches no existing table (orders, products, sms_outbox, settings stay).
-- Take a database backup first. Telegram messages already delivered are NOT
-- deleted by this; remove them in Telegram if needed.

DROP TABLE IF EXISTS telegram_deliveries;
DROP TABLE IF EXISTS telegram_events;
DROP TABLE IF EXISTS telegram_rate_limits;
DROP TABLE IF EXISTS telegram_destinations;
DROP TABLE IF EXISTS telegram_bots;
DROP TABLE IF EXISTS checkout_attempts;
DELETE FROM site_settings WHERE setting_key IN ('checkout_lead_settings', 'telegram_worker_heartbeat');
