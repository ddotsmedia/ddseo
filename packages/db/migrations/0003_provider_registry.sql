-- Provider registry seed (blueprint §5). Rates: dataforseo.com pricing pages, Nov 2026.
INSERT INTO provider_contracts (provider, endpoint, markets, price_unit, unit_price_usd, retention_days, attribution, allowed_outputs) VALUES
 ('ddseo','crawler',            '{*}', 'page',    0,       730, 'DDSEO crawler', '{display,report,export,api}'),
 ('dataforseo','serp_standard', '{*}', 'serp',    0.0006,  365, 'Data: DataForSEO', '{display,report}'),
 ('dataforseo','serp_live',     '{*}', 'serp',    0.002,   365, 'Data: DataForSEO', '{display,report}'),
 ('dataforseo','llm_scraper',   '{*}', 'result',  0.0012,  90,  'Data: DataForSEO (ChatGPT/Gemini interface)', '{display,report}'),
 ('dataforseo','llm_mentions',  '{*}', 'request', 0.1,     90,  'Data: DataForSEO LLM Mentions', '{display,report}'),
 ('google','gsc_search_analytics','{*}','request',0,       480, 'Google Search Console (customer-authorised)', '{display,report,export}'),
 ('google','ga4_data',          '{*}', 'request', 0,       480, 'Google Analytics 4 (customer-authorised)', '{display,report,export}')
ON CONFLICT DO NOTHING;
