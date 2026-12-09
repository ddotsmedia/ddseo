# Provider registry (mirrors `provider_contracts`)
| Provider / endpoint | Use | Price unit (USD) | Retention | Allowed outputs | Credential |
| --- | --- | --- | --- | --- | --- |
| ddseo / crawler | Technical evidence | page, own | 730 d | display, report, export, api | — |
| dataforseo / serp_standard | Rank tracking (weekly) | 0.0006 / SERP | 365 d | display, report | DFS_LOGIN, DFS_PASSWORD |
| dataforseo / serp_live | On-demand refresh | 0.002 / SERP | 365 d | display, report | same |
| dataforseo / llm_scraper | AI answers, interface method | 0.0012 / result | 90 d | display, report | same |
| dataforseo / llm_mentions | AI mention research | 0.1 / request + 0.001 / row | 90 d | display, report | same |
| google / gsc_search_analytics | Connected performance | free (quota) | 480 d | display, report, export | GOOGLE_CLIENT_ID/SECRET (OAuth, sensitive-scope review ≤10 d) |
| google / ga4_data | Connected performance | free (quota) | 480 d | display, report, export | same |
| dataforseo / maps + business_data | Local SEO grids, listings, reviews (S9) | per task (confirm on pricing page) | 365 d | display, report | DFS_LOGIN, DFS_PASSWORD |
| google / business_profile | Local SEO profile monitoring (S9) | free; API access needs Google approval | 480 d | display, report | GOOGLE_CLIENT_ID/SECRET |
| google / pagespeed + crux | SXO + Technical Audit (S3) | free (quota) | 480 d | display, report, export | GOOGLE_API_KEY |
| dataforseo / ai_mode | Google AI Mode answers + sources (S5) | from $0.0024 / page (priority) | 90 d | display, report | DFS_* |
| dataforseo / content_analysis | Brand mentions + sentiment (S7) | from $0.00003 / row | 365 d | display, report | DFS_* |
| dataforseo / google_trends + reviews | Trends (S4), reviews (S9) | per task | 365 d | display, report | DFS_* |
| google / url_inspection | Index status (S3) | free, quota-limited | 480 d | display, report | OAuth |
| google / knowledge_graph_search | Entity presence (S5) | free (API key) | 90 d | display, report | GOOGLE_API_KEY |
| google / merchant_api | Feed health (S7) | free | 90 d | display, report | OAuth |
| microsoft / clarity_export | Behaviour metrics (S6) | free; 10 req/project/day | 480 d | display, report | customer CLARITY_TOKEN |
| anthropic | Summaries, extraction | per token, hard cap | n/a | generated class only | ANTHROPIC_API_KEY |
| cloudflare r2 | Evidence, backups | per GB | per evidence policy | n/a | R2_* |
| resend | Email | free tier → plan | n/a | n/a | RESEND_API_KEY |
| stripe (UAE) | Billing (S6) | per transaction; +1% non-AED, +1% intl cards | n/a | n/a | STRIPE_* |

Excluded as data sources (competing-use terms): Semrush, Ahrefs, SE Ranking, Similarweb, SISTRIX, Mangools.
