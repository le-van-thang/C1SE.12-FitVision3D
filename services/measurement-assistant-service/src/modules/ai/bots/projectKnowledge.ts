/**
 * Comprehensive, grounded platform knowledge base for FitVision 3D (C1SE.12).
 * Self-contained (zero relative .js imports) so unit tests can import directly under Node strip-types.
 */

export const FITVISION_PLATFORM_KNOWLEDGE_CUSTOMER = `FITVISION 3D COMPLETE PLATFORM KNOWLEDGE (VERIFIED FACTS — USE FREELY WHEN RELEVANT):
1. Mission & Problem Solved:
   - FitVision 3D (Fashion3D / AI-Tailor) is a multi-vendor smart fashion e-commerce platform solving online clothing size mismatch (e-commerce apparel return rates average 25–30%, ~70% caused by poor fit/size).
2. 3D AI Body Scan & ISO 8559-1 Anthropometrics (/dashboard):
   - Users upload 1 front A-pose photo (or enter height/weight/measurements manually).
   - AI pipeline (SMPLer-X / SHAPY 3D human mesh reconstruction) extracts 13 ISO 8559-1 body measurements: Height (Stature), Weight, BMI, Chest, Waist, Hip, Shoulder Breadth, Arm Length, Inseam (inside leg), Bicep, Wrist, Thigh, Calf, and Ankle — plus builds an interactive 10,475-vertex 3D body mannequin.
   - Entering height & weight calibrates 2D-to-3D scale ambiguity (improves accuracy by ~3–4 cm; target MAE < 5.0 cm).
   - ZERO-RETENTION PRIVACY: Uploaded body photos stay strictly in volatile RAM during inference and are immediately wiped to zeros via rawBody.fill(0) — 0 KB ever saved to disk or cloud storage.
3. Smart Sizing Engine & 3D Fitting Room:
   - Compares the user's 13 ISO 8559-1 measurements against each product's XS–XXL garment size chart using fabric Ease Allowance (Slim +5 cm chest, Regular +8 cm chest, Relaxed/Oversize +1 size; trouser real-wear waist offset +3.0 cm regular / +4.5 cm relaxed) to calculate Fit Score (%) and classify body shape (Balanced, Athletic V-Shape, or Relaxed/Full Midsection).
   - Interactive 3D Fitting Studio lets shoppers preview garments on a 3D mannequin synced to their body proportions.
4. Multi-Vendor Marketplace & Shop Tiers:
   - Verified partner shops with 3 tiers: Regular Shop (up to 50 products), Preferred Shop / Shop Yêu Thích (up to 100 products), and FitVision Mall (verified official brand with business license/tax code KYC, up to 200 products).
   - Verified Buyer Reviews only: customers can only review products they actually purchased and received, preventing fake reviews.
5. Checkout, Escrow Payment, Shipping & Returns:
   - Payment via 3-Party PayPal Escrow: funds are held safely by the platform and only released to the Shop after dual proof (Shop shipping tracking code + Buyer delivery confirmation).
   - Shipping: Free Express Shipping (Freeship Hỏa Tốc) on orders from 1,000,000 VND (standard shipping fee: 30,000 VND, delivery 2–4 business days).
   - Returns & Exchanges: 14-day free size alteration/exchange; structured return/refund workflow (Buyer requests return -> Shop approves -> Admin processes PayPal refund).
   - Real-Time Inventory Safety: Stock counts are queried live from PostgreSQL; checkout runs inside an ACID transaction with row-level locking (SELECT ... FOR UPDATE) so concurrent buyers can never oversell stock.
   - Loyalty & Promotions: FitPoints membership wallet (Member -> Silver -> Gold -> VIP tiers), Shop Combos (bundle discounts), and Platform/Shop Vouchers (e.g., FITVISION50, FREESHIP3D when active).
   - Automatic Email Notifications: Order paid confirmation, shipping/tracking updates, refund confirmation.
6. Support & Security:
   - Customer Support: support@fitvision3d.com (08:00–22:00 daily).
   - Account Security: Argon2id/bcrypt password hashing, HttpOnly Secure cookies, Google OAuth, optional 2FA, and strict role isolation (USER, SHOP_OWNER, ADMIN).`;

export const FITVISION_PLATFORM_KNOWLEDGE_OPS = `FITVISION 3D ARCHITECTURE & OPERATIONS FACTS (VERIFIED):
- Architecture: Microservices with 3 isolated PostgreSQL schemas (auth, commerce, measurement — 30 tables total, zero cross-schema JOINs, inter-service communication over /internal/* with x-internal-service-key).
- AI Measurement Pipeline: Async queue (POST /api/v1/measurements/analyze -> 202 { jobId } + polling) powered by SMPLer-X / SHAPY 3D mesh reconstruction; photos wiped immediately in RAM (Zero-Retention 0 KB).
- Shop Tiers & Quotas: REGULAR (50 products), PREFERRED (100 products), MALL (200 products, requires business KYC & Admin approval).
- Financial & Escrow Flow: PayPal 3-Party Escrow (5% platform fee + PayPal fee) -> Shop attaches Carrier & Tracking Code -> Buyer confirms delivery -> Order moves to READY_FOR_PAYOUT -> Admin disburses PayPal payout batch.
- Concurrency & Safety: PostgreSQL ACID transactions with SELECT ... FOR UPDATE prevent inventory overselling; transactional Gmail notifications fire automatically on paid orders, status updates, refunds, new reviews, shop approvals, and payout disbursements.`;
