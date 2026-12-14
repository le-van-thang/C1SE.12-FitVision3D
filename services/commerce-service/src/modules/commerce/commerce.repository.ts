/**
 * Commerce Repository Facade
 * Combines specialized domain repositories (catalog, orders, paypal, payouts, shops, membership)
 * while preserving existing exported helper and repository contracts.
 */
import {
  type MembershipTierId,
  type OrderPayoutBreakdown,
  assertShopAntiSpam,
  computeOrderPayoutBreakdown,
  evaluateOrderPayoutEligibility,
  resolvePayPalPayoutItemOutcome,
} from './repositories/commerce.shared.js';
import { settingsCatalogRepository } from './repositories/settingsCatalog.repository.js';
import { membershipRepository } from './repositories/membership.repository.js';
import { orderRepository } from './repositories/order.repository.js';
import { paypalRepository } from './repositories/paypal.repository.js';
import { shopRepository } from './repositories/shop.repository.js';
import { payoutRepository } from './repositories/payout.repository.js';
import { comboRepository } from './repositories/combo.repository.js';
import { cartRepository } from './repositories/cart.repository.js';

export type { MembershipTierId, OrderPayoutBreakdown };
export {
  assertShopAntiSpam,
  computeOrderPayoutBreakdown,
  evaluateOrderPayoutEligibility,
  resolvePayPalPayoutItemOutcome,
};

export const commerceRepository = {
  ...settingsCatalogRepository,
  ...membershipRepository,
  ...orderRepository,
  ...paypalRepository,
  ...shopRepository,
  ...payoutRepository,
  ...comboRepository,
  ...cartRepository,
};
