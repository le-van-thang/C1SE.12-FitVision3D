import { query } from '../../../config/database.js';
import { ensureCommerceTablesAndSeed } from '../commerce.bootstrap.js';
import { MembershipTierId, OFFER_COST_MAP, computeTierFromSpend } from './commerce.shared.js';
import { settingsCatalogRepository } from './settingsCatalog.repository.js';

export const membershipRepository = {
  async ensureMembershipRow(userId: string) {
    await ensureCommerceTablesAndSeed();
    const existing = await query('SELECT * FROM user_memberships WHERE user_id = $1 LIMIT 1', [userId]);
    if (existing.length > 0) return existing[0];

    const created = await query(
      `INSERT INTO user_memberships (user_id, total_spend, tier_id, bonus_points, spent_points, unlocked_codes)
       VALUES ($1, 0, 'member', 90, 0, '["FITMEMBER50"]'::jsonb)
       ON CONFLICT (user_id) DO NOTHING
       RETURNING *`,
      [userId]
    );
    if (created.length > 0) {
      await query(
        `INSERT INTO membership_point_logs (user_id, action_type, points_delta, description)
         VALUES ($1, 'WELCOME_BONUS', 90, 'Thưởng chào mừng thành viên Atelier & Hồ sơ 3D (+40 + 50 pts)')`,
        [userId]
      );
      return created[0];
    }
    const retry = await query('SELECT * FROM user_memberships WHERE user_id = $1 LIMIT 1', [userId]);
    return retry[0];
  },

  async syncMembershipSpend(userId: string) {
    await membershipRepository.ensureMembershipRow(userId);
    const spendRows = await query<{ total_spend: string }>(
      `SELECT COALESCE(SUM(total_amount), 0)::bigint AS total_spend
       FROM orders
       WHERE customer_id = $1 AND status <> 'cancelled' AND (payment_status = 'paid' OR status = 'completed')`,
      [userId]
    );
    const totalSpend = parseInt(spendRows[0]?.total_spend || '0', 10);
    const settings = await settingsCatalogRepository.getSettings().catch(() => null);
    const tierId = computeTierFromSpend(totalSpend, {
      silver: settings ? Number(settings.tier_silver_min_spend) : undefined,
      gold: settings ? Number(settings.tier_gold_min_spend) : undefined,
      vip: settings ? Number(settings.tier_vip_min_spend) : undefined,
    });

    const updated = await query(
      `UPDATE user_memberships
       SET total_spend = $2, tier_id = $3, updated_at = NOW()
       WHERE user_id = $1
       RETURNING *`,
      [userId, totalSpend, tierId]
    );
    return updated[0];
  },

  async getMembershipWallet(userId: string) {
    const row = await membershipRepository.syncMembershipSpend(userId);
    const spendPoints = Math.floor((Number(row.total_spend) || 0) / 10_000);
    const bonusPoints = Number(row.bonus_points) || 0;
    const spentPoints = Number(row.spent_points) || 0;
    const availablePoints = Math.max(0, spendPoints + bonusPoints - spentPoints);

    const logs = await query(
      `SELECT id, action_type, points_delta, description, created_at
       FROM membership_point_logs
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 15`,
      [userId]
    );

    return {
      userId,
      totalSpend: Number(row.total_spend) || 0,
      tierId: (row.tier_id || 'member') as MembershipTierId,
      spendPoints,
      bonusPoints,
      spentPoints,
      availablePoints,
      unlockedCodes: Array.isArray(row.unlocked_codes) ? row.unlocked_codes : ['FITMEMBER50'],
      lastCheckInDate: row.last_check_in_date || null,
      logs,
    };
  },

  async dailyCheckIn(userId: string) {
    const row = await membershipRepository.ensureMembershipRow(userId);
    const today = new Date().toISOString().slice(0, 10);
    if (row.last_check_in_date === today) {
      const wallet = await membershipRepository.getMembershipWallet(userId);
      return { alreadyCheckedIn: true, wallet };
    }

    await query(
      `UPDATE user_memberships
       SET bonus_points = bonus_points + 20,
           last_check_in_date = $2,
           updated_at = NOW()
       WHERE user_id = $1`,
      [userId, today]
    );
    await query(
      `INSERT INTO membership_point_logs (user_id, action_type, points_delta, description)
       VALUES ($1, 'CHECK_IN', 20, $2)`,
      [userId, `Điểm danh hằng ngày (${today})`]
    );

    const wallet = await membershipRepository.getMembershipWallet(userId);
    return { alreadyCheckedIn: false, wallet };
  },

  async redeemMembershipVoucher(userId: string, rawCode: string) {
    const code = rawCode.trim().toUpperCase();
    const costPts = OFFER_COST_MAP[code];
    if (!costPts) {
      throw new Error(`Mã ưu đãi ${code} không nằm trong danh sách đổi điểm hội viên.`);
    }

    const wallet = await membershipRepository.getMembershipWallet(userId);
    if (wallet.unlockedCodes.includes(code)) {
      return { alreadyUnlocked: true, wallet };
    }
    if (wallet.availablePoints < costPts) {
      throw new Error(`Cần thêm ${costPts - wallet.availablePoints} FitPoints để đổi mã ${code}.`);
    }

    const nextUnlocked = [...wallet.unlockedCodes, code];
    await query(
      `UPDATE user_memberships
       SET spent_points = spent_points + $2,
           unlocked_codes = $3::jsonb,
           updated_at = NOW()
       WHERE user_id = $1`,
      [userId, costPts, JSON.stringify(nextUnlocked)]
    );
    await query(
      `INSERT INTO membership_point_logs (user_id, action_type, points_delta, description)
       VALUES ($1, 'REDEEM_VOUCHER', $2, $3)`,
      [userId, -costPts, `Đổi mã ưu đãi ${code} (-${costPts} FitPoints)`]
    );

    const updated = await membershipRepository.getMembershipWallet(userId);
    return { alreadyUnlocked: false, wallet: updated };
  },

  async awardOrderEarnPointsIfNeeded(order: { id: string; customer_id: string; total_amount: number }) {
    const earnedPts = Math.floor((Number(order.total_amount) || 0) / 10_000);
    if (earnedPts <= 0 || !order.customer_id) return;
    const tag = `đơn hàng ${order.id} `;
    const existingLog = await query<{ id: number }>(
      `SELECT id FROM membership_point_logs
       WHERE user_id = $1 AND action_type = 'ORDER_EARN' AND description LIKE $2
       LIMIT 1`,
      [order.customer_id, `%${tag}%`]
    );
    if (existingLog.length > 0) return;

    await query(
      `INSERT INTO membership_point_logs (user_id, action_type, points_delta, description)
       VALUES ($1, 'ORDER_EARN', $2, $3)`,
      [
        order.customer_id,
        earnedPts,
        `Tích điểm đơn hàng ${order.id} (${Number(order.total_amount).toLocaleString('vi-VN')}₫)`,
      ]
    );
  },

  async reconcileCancelledOrderPoints(order: { id: string; customer_id: string; total_amount: number }) {
    const earnedPts = Math.floor((Number(order.total_amount) || 0) / 10_000);
    if (earnedPts <= 0 || !order.customer_id) return;
    const earned = await query<{ id: number }>(
      `SELECT id FROM membership_point_logs
       WHERE user_id = $1 AND action_type = 'ORDER_EARN' AND description LIKE $2
       LIMIT 1`,
      [order.customer_id, `%đơn hàng ${order.id} %`]
    );
    if (earned.length === 0) return;
    const deducted = await query<{ id: number }>(
      `SELECT id FROM membership_point_logs
       WHERE user_id = $1 AND action_type = 'ORDER_CANCEL_DEDUCT' AND description LIKE $2
       LIMIT 1`,
      [order.customer_id, `%${order.id}%`]
    );
    if (deducted.length > 0) return;
    await query(
      `INSERT INTO membership_point_logs (user_id, action_type, points_delta, description)
       VALUES ($1, 'ORDER_CANCEL_DEDUCT', $2, $3)`,
      [order.customer_id, -earnedPts, `Hoàn điểm do hủy đơn hàng ${order.id}`]
    );
  },
};

