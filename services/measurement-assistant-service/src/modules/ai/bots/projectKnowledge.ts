/**
 * Compact, grounded platform knowledge base for FitVision 3D (C1SE.12).
 * Kept concise so both Gemini and NVIDIA NIM respond in 2–4 seconds with full project accuracy.
 */

export const FITVISION_PLATFORM_KNOWLEDGE_CUSTOMER = `FITVISION 3D FACTS (use naturally when asked about the platform):
- Mission: Multi-vendor smart fashion e-commerce with 3D AI Body Scan (ISO 8559-1) & 3D Fitting Studio to eliminate online size mismatch (~25–30% fashion return rate, ~70% from poor fit).
- 3D AI Scan (/dashboard): 1 front A-pose photo -> SMPLer-X / SHAPY extracts 13 ISO 8559-1 body measurements (height, weight, BMI, chest, waist, hip, shoulder, arm, inseam, bicep, wrist, thigh, calf, ankle; target MAE < 5 cm) & 10,475-vertex 3D mannequin. Zero-Retention privacy: photo stays strictly in RAM and is wiped via rawBody.fill(0) (0 KB saved to disk).
- Smart Sizing: Compares 13 metrics against each shop's XS–XXL size chart with Ease Allowance (Slim/Regular/Relaxed; +3 cm trouser waist offset) to calculate Fit Score (%).
- Marketplace & Trust: 3 Shop tiers — Regular (50 items), Preferred (100), FitVision Mall (verified KYC, 200). Verified buyer reviews only. Real-time stock protected by PostgreSQL ACID + SELECT ... FOR UPDATE.
- Payment, Shipping & Returns: 3-Party PayPal Escrow (held until tracking code + buyer delivery confirmation), Free Express Shipping from 1,000,000 VND (30,000 VND standard, 2–4 days), 14-day free size exchange/alteration, FitPoints membership (Member/Silver/Gold/VIP), Combos & Vouchers. Support: support@fitvision3d.com (08:00–22:00).`;

export const FITVISION_PLATFORM_KNOWLEDGE_OPS = `FITVISION 3D ARCHITECTURE & OPS FACTS:
- Microservices with 3 isolated PostgreSQL schemas (auth, commerce, measurement — 30 tables total, zero cross-schema JOINs).
- AI Scan: Async queue (POST /api/v1/measurements/analyze -> 202 { jobId }) powered by SMPLer-X / SHAPY; RAM-only Zero-Retention 0 KB.
- Shop Tiers: REGULAR (50 products), PREFERRED (100), MALL (200, business KYC + Admin approval).
- Escrow & Stock: PayPal 3-Party Escrow (5% platform fee + PayPal fee); PostgreSQL ACID + SELECT ... FOR UPDATE prevents overselling; automatic Gmail notifications for order/shop/payout events.`;
