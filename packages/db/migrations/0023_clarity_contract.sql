-- Additive: Microsoft Clarity (customer-authorised project token). Display + report only; raw rows are not exported.
INSERT INTO provider_contracts (provider, endpoint, markets, price_unit, unit_price_usd, retention_days, attribution, allowed_outputs) VALUES
 ('clarity','live_insights','{*}','request',0,90,'Microsoft Clarity (customer-authorised)','{display,report}')
ON CONFLICT DO NOTHING;
