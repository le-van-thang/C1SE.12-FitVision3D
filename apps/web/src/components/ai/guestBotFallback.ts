/**
 * Local bilingual (VI/EN) FAQ & shop advisor for unauthenticated guest visitors.
 * Avoids consuming live LLM API quota for guests while providing rich, accurate
 * answers about FitVision 3D shop policies, sizing, 3D scanning, privacy, and support.
 */

export type GuestBotLang = 'vi' | 'en';

export interface GuestBotReply {
  text: string;
  lang: GuestBotLang;
}

const VIETNAMESE_DIACRITICS_RE =
  /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;

const VIETNAMESE_ASCII_HINTS_RE =
  /\b(sp|dh|kh|sz|sl|dt|cc|cn|ko|dc|bn|ntn|ib|rep|tk|mk|fs|1s|2s|3s|4s|5s|xin chao|chao|cam on|giup|tu van|don hang|doi tra|hoan tien|hoan hang|giao hang|van chuyen|lien he|ho tro|kich co|bang size|chieu cao|can nang|phong thu|dang nhap|san pham|cua hang|gian hang|mo shop|bao mat|freeship|gia bao nhieu|ao|quan|dam|vay|mua|tim)\b/i;

function normalizeViSearch(text: string): string {
  const noAccents = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase();
  return noAccents
    .replace(/\bsp\b/g, 'san pham')
    .replace(/\bdh\b/g, 'don hang')
    .replace(/\bkh\b/g, 'khach hang')
    .replace(/\bsz\b/g, 'size')
    .replace(/\bcc\b/g, 'chieu cao')
    .replace(/\bcn\b/g, 'can nang')
    .replace(/\bfs\b/g, 'freeship')
    .replace(/\b(?:ko|k)\b/g, 'khong')
    .replace(/\b(?:dc)\b/g, 'duoc');
}

const ENGLISH_HINTS_RE =
  /\b(hi|hello|hey|good morning|good afternoon|good evening|size|sizing|chart|height|weight|ship|shipping|delivery|free shipping|return|refund|exchange|escrow|pay|payment|paypal|voucher|discount|coupon|order|track|scan|3d|try on|try-on|privacy|photo|camera|shop|store|product|shirt|dress|pants|blazer|polo|contact|support|help|email|hotline|login|sign in|sell|merchant|thank|thanks|how|what|where|when|why|can|do|does|is|are)\b/i;

export function detectGuestMessageLang(query: string, uiLocale = 'vi'): GuestBotLang {
  const clean = query.trim();
  if (!clean) {
    return uiLocale === 'en' ? 'en' : 'vi';
  }
  if (VIETNAMESE_DIACRITICS_RE.test(clean) || VIETNAMESE_ASCII_HINTS_RE.test(clean)) {
    return 'vi';
  }
  if (ENGLISH_HINTS_RE.test(clean)) {
    return 'en';
  }
  return uiLocale === 'en' ? 'en' : 'vi';
}

function tryEstimateQuickSize(query: string, lang: GuestBotLang): string | null {
  const norm = normalizeViSearch(query).replace(/,/g, '.');
  const meterCompact = norm.match(/\b1\s*m\s*(\d{1,2})\b/i);
  const meterShort = norm.match(/(?:^|[\s,;/(-])m(\d{1,2})\b/i);
  const meterDecimal = norm.match(/\b(1\.\d{1,2})\s*m\b/i);
  const cmMatch = norm.match(/\b(1[4-9]\d|2[0-2]\d)\s*(?:cm)?\b/i);
  const kgMatch = norm.match(/\b([3-9]\d|1[0-4]\d)(?:\.\d)?\s*(?:kg|kilo|ky|ki|can)\b/i);

  let heightCm: number | null = null;
  if (meterCompact) {
    const dec = meterCompact[1].length === 1 ? Number(meterCompact[1]) * 10 : Number(meterCompact[1]);
    heightCm = 100 + dec;
  } else if (meterShort) {
    const dec = meterShort[1].length === 1 ? Number(meterShort[1]) * 10 : Number(meterShort[1]);
    heightCm = 100 + dec;
  } else if (meterDecimal) {
    heightCm = Math.round(parseFloat(meterDecimal[1]) * 100);
  } else if (cmMatch) {
    heightCm = Number(cmMatch[1]);
  }

  let weightKg: number | null = kgMatch ? Number(kgMatch[1]) : null;
  if (heightCm !== null && weightKg === null) {
    const nums = norm.match(/\b\d{2,3}\b/g)?.map(Number) ?? [];
    const candidate = nums.find((n) => n !== heightCm && n >= 35 && n <= 150);
    if (candidate !== undefined) weightKg = candidate;
  }

  if (heightCm === null || weightKg === null) return null;

  const bmi = weightKg / Math.pow(heightCm / 100, 2);
  const sizes = ['XS', 'S', 'M', 'L', 'XL', 'XXL'] as const;
  let idx = 2;
  if (weightKg < 50 && heightCm < 164) idx = 0;
  else if (weightKg <= 58 && heightCm <= 170) idx = 1;
  else if (weightKg <= 66 && heightCm <= 175) idx = 2;
  else if (weightKg <= 75 && heightCm <= 181) idx = 3;
  else if (weightKg <= 85 && heightCm <= 187) idx = 4;
  else idx = 5;

  const wantsLoose = /(oversize|form rong|mac rong|rong rai|thoai mai|baggy|loose)/i.test(norm);
  const hasBelly = /(co bung|bung to|mum mim|tron nguoi)/i.test(norm);
  const topIdx = Math.min(5, idx + (wantsLoose ? 1 : 0));
  const bottomIdx = Math.min(5, idx + (hasBelly ? 1 : 0));
  const topSize = sizes[topIdx];
  const bottomSize = sizes[bottomIdx];
  const pantsNumeric: Record<string, string> = {
    XS: '27–28',
    S: '28–29',
    M: '30–31',
    L: '31–32',
    XL: '33–34',
    XXL: '35–36',
  };

  if (lang === 'en') {
    return (
      `Based on **${heightCm} cm / ${weightKg} kg** (BMI ~${bmi.toFixed(1)}), I recommend:\n` +
      `• **Tops/Shirts:** size **${topSize}** · **Pants:** size **${bottomSize}** (waist **${pantsNumeric[bottomSize]}**)\n` +
      `• For exact 13-point ISO 8559-1 body measurements (MAE < 5 cm, 0 KB photo saved), try our [3D AI Scan here](/dashboard)!`
    );
  }

  return (
    `Với thông số **${heightCm} cm / ${weightKg} kg** (BMI ~${bmi.toFixed(1)}), mình gợi ý chuẩn form:\n` +
    `• **Áo (sơ mi/polo/blazer):** size **${topSize}** · **Quần:** size **${bottomSize}** (size số **${pantsNumeric[bottomSize]}**)\n` +
    `• Để đo chính xác từng vòng cơ thể (13 chỉ số chuẩn ISO 8559-1, xóa ảnh ngay trên RAM 0 KB), bạn thử [Quét AI 3D tại đây](/dashboard) nhé!`
  );
}

interface GuestFaqRule {
  pattern: RegExp;
  vi: string;
  en: string;
}

const GUEST_FAQ_RULES: GuestFaqRule[] = [
  {
    pattern: /^(hi|hello|hey|alo|chào|xin chào|good\s*(morning|afternoon|evening))\b[!.?\s]*$/i,
    vi:
      `Xin chào! Tôi là **FitVision Stylist** — trợ lý mua sắm & tư vấn size 3D.\n` +
      `Tôi có thể hỗ trợ bạn ngay:\n` +
      `• **Tư vấn size nhanh** (thử nhắn chiều cao & cân nặng, ví dụ: *170cm 65kg*)\n` +
      `• **Sản phẩm & bảng size** (Áo sơ mi, Polo, Quần tây, Đầm lụa, Blazer)\n` +
      `• **Quét AI 3D & Bảo mật ảnh** (0 KB lưu đĩa)\n` +
      `• **Giao hàng, Đổi trả 14 ngày, Thanh toán & Liên hệ hỗ trợ**`,
    en:
      `Hello! I am **FitVision Stylist** — your shopping & 3D sizing assistant.\n` +
      `I can help you right away with:\n` +
      `• **Quick size advice** (try typing your height & weight, e.g. *172cm 65kg*)\n` +
      `• **Products & Size Charts** (Shirts, Polo, Trousers, Silk Dresses, Blazers)\n` +
      `• **3D AI Scan & Zero-Retention Privacy** (0 KB saved to disk)\n` +
      `• **Shipping, 14-day Returns, Payment & Customer Support**`,
  },
  {
    pattern: /\b(cảm ơn|cam on|thank|thanks|tks|ok|oke)\b/i,
    vi:
      `Rất vui được hỗ trợ bạn! Nếu cần tư vấn thêm về size, sản phẩm, giao hàng hay liên hệ hỗ trợ, bạn cứ nhắn tại đây nhé.`,
    en:
      `You're very welcome! Feel free to ask anytime about sizing, products, shipping, returns, or support.`,
  },
  {
    pattern: /(liên hệ|lien he|hỗ trợ|ho tro|hotline|email|cskh|tổng đài|contact|support|customer\s*service|help\s*desk|phone|address|địa chỉ)/i,
    vi:
      `**Thông tin Liên hệ & Hỗ trợ FitVision 3D:**\n` +
      `• **Email hỗ trợ:** support@fitvision3d.com\n` +
      `• **Giờ làm việc:** 08:00 – 22:00 hằng ngày (kể cả cuối tuần)\n` +
      `• **Khu vực vận hành:** Đà Nẵng, Việt Nam (DTU International School Capstone C1SE.12)\n` +
      `• **Hỗ trợ đơn hàng / Hoàn tiền Escrow:** Vui lòng đăng nhập vào tài khoản để gửi yêu cầu trực tiếp trên đơn hàng của bạn.`,
    en:
      `**FitVision 3D Contact & Support:**\n` +
      `• **Support Email:** support@fitvision3d.com\n` +
      `• **Support Hours:** 08:00 – 22:00 daily (including weekends)\n` +
      `• **Location:** Da Nang, Vietnam (DTU International School — C1SE.12)\n` +
      `• **Order / Escrow Disputes:** Please sign in to open a return or support request directly on your order.`,
  },
  {
    pattern: /(ship|freeship|giao hàng|giao hang|vận chuyển|van chuyen|phí ship|delivery|shipping)/i,
    vi:
      `**Chính sách Giao hàng FitVision 3D:**\n` +
      `• **Freeship hỏa tốc** cho đơn hàng từ **1.000.000₫** trở lên.\n` +
      `• Phí giao hàng tiêu chuẩn cho đơn dưới 1.000.000₫: **30.000₫**.\n` +
      `• Khi Shop giao hàng, hệ thống cập nhật **Đơn vị vận chuyển & Mã vận đơn** để bạn theo dõi và xác nhận đã nhận hàng.`,
    en:
      `**FitVision 3D Shipping Policy:**\n` +
      `• **Free Express Shipping** on orders from **1,000,000 VND** and above.\n` +
      `• Standard shipping fee below 1,000,000 VND: **30,000 VND**.\n` +
      `• Once shipped, the shop attaches a **Carrier & Tracking Code** so you can track and confirm delivery.`,
  },
  {
    pattern: /(đổi|doi|trả|tra hang|hoàn tiền|hoan tien|hoàn hàng|hoan hang|bảo hành|return|refund|exchange|escrow)/i,
    vi:
      `**Chính sách Đổi trả & Bảo vệ Escrow:**\n` +
      `• **Đổi / sửa size miễn phí trong 14 ngày** nếu mặc chưa vừa.\n` +
      `• **Cơ chế Escrow 3 bên:** Tiền thanh toán được giữ an toàn cho đến khi Shop cung cấp mã vận đơn và bạn bấm **"Đã nhận được hàng"**.\n` +
      `• Nếu có vấn đề, bạn có thể gửi yêu cầu **Hoàn hàng / Hoàn tiền** ngay trong mục Đơn hàng sau khi đăng nhập.`,
    en:
      `**Returns & 3-Party Escrow Protection:**\n` +
      `• **Free size alteration or exchange within 14 days** if the fit is not right.\n` +
      `• **Escrow Protection:** Funds are held safely until the shop provides a tracking code and you click **"Confirm Delivery"**.\n` +
      `• Need a refund? Sign in and submit a **Return / Refund** request directly from your order details.`,
  },
  {
    pattern: /(thanh toán|thanh toan|paypal|voucher|mã giảm|ma giam|khuyến mãi|khuyen mai|payment|pay|checkout|discount|coupon)/i,
    vi:
      `**Thanh toán & Voucher trên FitVision 3D:**\n` +
      `• Hỗ trợ thanh toán an toàn qua **PayPal Sandbox Escrow** (tự động quy đổi VND ↔ USD theo tỷ giá hệ thống).\n` +
      `• Hỗ trợ áp dụng **Voucher của sàn** và **Voucher riêng của từng Shop** (đã được Admin kiểm duyệt) ngay tại bước Thanh toán.\n` +
      `• Bạn cần đăng nhập để áp dụng voucher, tích điểm thành viên và đặt hàng.`,
    en:
      `**Payment & Vouchers on FitVision 3D:**\n` +
      `• Checkout is secured via **PayPal Sandbox Escrow** with automatic VND ↔ USD conversion.\n` +
      `• You can apply both **Platform Vouchers** and **Admin-approved Shop Vouchers** at checkout.\n` +
      `• Please sign in to apply vouchers, earn membership points, and place orders.`,
  },
  {
    pattern: /(quét|quet|scan|3d|lưu ảnh|luu anh|bảo mật|bao mat|quyền riêng tư|privacy|photo|camera|smpler|iso)/i,
    vi:
      `**Công nghệ Quét AI 3D & Bảo mật ảnh 0 KB:**\n` +
      `• Chỉ cần **1 ảnh đứng tư thế A-pose**, hệ thống trích xuất **13 chỉ số chuẩn ISO 8559-1** (mục tiêu sai số ` +
      '`MAE < 5.0 cm`' +
      `) và dựng mô hình **3D Mannequin 10.475 đỉnh**.\n` +
      `• Nhập thêm **Chiều cao & Cân nặng** giúp hiệu chỉnh tỷ lệ chính xác hơn **3–4 cm**.\n` +
      `• **Cam kết Zero-Retention:** Ảnh chỉ xử lý tạm trên RAM và tự xóa sạch bằng ` +
      '`rawBody.fill(0)`' +
      ` — **0 KB lưu trên ổ đĩa**.`,
    en:
      `**3D AI Body Scan & Zero-Retention Privacy:**\n` +
      `• From a single **A-pose photo**, our AI extracts **13 ISO 8559-1 body metrics** (target ` +
      '`MAE < 5.0 cm`' +
      `) and builds a **10,475-vertex 3D Mannequin**.\n` +
      `• Providing **Height & Weight** calibrates 2D scale and improves accuracy by **~3–4 cm**.\n` +
      `• **0 KB Saved:** Photos stay strictly in RAM and are wiped immediately via ` +
      '`rawBody.fill(0)`' +
      `.`,
  },
  {
    pattern: /(thử đồ|thu do|try on|try-on|catvton|phòng thử|phong thu|mannequin|fitting)/i,
    vi:
      `**Phòng Thử Đồ 3D & Thử Đồ 2D (CatVTON):**\n` +
      `• Bạn có thể xoay **360° mô hình 3D Mannequin** theo đúng số đo của mình và xem % độ vừa vặn (**Fit Match**) cho từng size XS–XXL.\n` +
      `• Ngoài ra còn có **Thử đồ 2D ảo (CatVTON)** để xem trước dáng áo lên người. Hãy đăng nhập để lưu hồ sơ 3D và trải nghiệm đầy đủ!`,
    en:
      `**3D Virtual Studio & 2D Try-On (CatVTON):**\n` +
      `• Inspect your **360° 3D Mannequin** matched to your measurements with a live **Fit Match %** across sizes XS–XXL.\n` +
      `• You can also preview garments with **CatVTON 2D Virtual Try-On**. Sign in to save your 3D profile and try it live!`,
  },
  {
    pattern: /(đơn hàng|don hang|kiểm tra đơn|kiem tra don|vận đơn|van don|order|track)/i,
    vi:
      `**Kiểm tra Đơn hàng:**\n` +
      `• Để bảo vệ thông tin cá nhân, dữ liệu đơn hàng được gắn riêng theo tài khoản đã đăng nhập.\n` +
      `• Bạn hãy bấm nút **Đăng nhập** bên dưới để xem trạng thái đơn, mã vận đơn và lịch sử thanh toán của mình.`,
    en:
      `**Order Tracking:**\n` +
      `• For your privacy, order details are strictly tied to your authenticated account.\n` +
      `• Click **Sign In** below to view your order status, tracking code, and Escrow history.`,
  },
  {
    pattern: /(mở shop|mo shop|bán hàng|ban hang|đăng ký shop|dang ky shop|chủ shop|chu shop|open\s*shop|sell|merchant|seller)/i,
    vi:
      `**Đăng ký Mở Gian hàng (Shop Owner):**\n` +
      `• FitVision 3D là sàn thời trang đa gian hàng: Chủ Shop có thể đăng ký tài khoản Shop, thiết lập **Bảng thông số size (XS–XXL)**, quản lý tồn kho, tạo Voucher và theo dõi **Sổ cái đối soát PayPal**.\n` +
      `• Hãy bấm **Đăng nhập / Đăng ký Shop** ở góc trên để gửi hồ sơ xét duyệt cho Admin.`,
    en:
      `**Becoming a Shop Owner:**\n` +
      `• FitVision 3D is a multi-shop marketplace: Shop Owners can manage **XS–XXL size charts**, inventory, shop vouchers, and a dedicated **PayPal Payouts ledger**.\n` +
      `• Click **Sign In / Register Shop** in the header to submit your shop application for Admin approval.`,
  },
  {
    pattern: /(san pham|ao|quan|dam|vay|blazer|polo|so mi|size|bang size|chieu cao|can nang|product|shirt|dress|pants|trouser|catalog|price|gia)/i,
    vi:
      `**Sản phẩm & Tư vấn Size tại FitVision 3D:**\n` +
      `• Shop hiện có các dòng thời trang may đo chuẩn mực: **Áo sơ mi Giza Cotton**, **Áo Polo**, **Quần tây & Chino**, **Đầm lụa Mulberry**, và **Áo Blazer Wool Blend** (đủ 6 size **XS – XXL**).\n` +
      `• Bạn có thể nhắn **chiều cao & cân nặng** (ví dụ: *172cm 65kg*) để tôi gợi ý size nhanh ngay tại đây, hoặc mở [Xem Danh Mục Sản Phẩm](/) và [Quét AI 3D](/dashboard)!`,
    en:
      `**Products & Sizing at FitVision 3D:**\n` +
      `• Our curated multi-shop catalog features **Giza Cotton Shirts**, **Polo Shirts**, **Trousers & Chinos**, **Mulberry Silk Dresses**, and **Wool Blend Blazers** across **XS – XXL**.\n` +
      `• Type your **height & weight** (e.g. *172cm 65kg*) for an instant size estimate right here, or explore [Browse Catalog](/) and [3D AI Scan](/dashboard)!`,
  },
];

export function buildGuestMockReply(query: string, uiLocale = 'vi'): GuestBotReply {
  const lang = detectGuestMessageLang(query, uiLocale);

  const quickSize = tryEstimateQuickSize(query, lang);
  if (quickSize) {
    return { text: quickSize, lang };
  }

  const normalized = normalizeViSearch(query);
  for (const rule of GUEST_FAQ_RULES) {
    if (rule.pattern.test(query) || rule.pattern.test(normalized)) {
      return { text: lang === 'en' ? rule.en : rule.vi, lang };
    }
  }

  if (lang === 'en') {
    return {
      text:
        `I'm **FitVision Stylist** (Guest Mode). I can answer questions about:\n` +
        `• **Size Advice:** Send your height & weight (e.g. *172cm 65kg*)\n` +
        `• **3D AI Scan & Privacy:** 13 ISO metrics, 0 KB saved on disk\n` +
        `• **Shipping & Returns:** Free shipping from 1M VND, 14-day free exchange, PayPal Escrow\n` +
        `• **Support Contact:** support@fitvision3d.com (08:00–22:00 daily)\n` +
        `Sign in below to unlock personalized 3D sizing and order tracking!`,
      lang,
    };
  }

  return {
    text:
      `Mình là **FitVision Stylist** (Chế độ Khách tham quan). Bạn có thể hỏi mình về:\n` +
      `• **Tư vấn size nhanh:** Nhắn chiều cao & cân nặng (ví dụ: *170cm 65kg*)\n` +
      `• **Quét AI 3D & Bảo mật:** 13 chỉ số ISO 8559-1, xóa ảnh trên RAM (0 KB lưu đĩa)\n` +
      `• **Giao hàng & Đổi trả:** Freeship từ 1.000.000₫, đổi sửa miễn phí 14 ngày, bảo vệ Escrow\n` +
      `• **Liên hệ hỗ trợ:** support@fitvision3d.com (08:00 – 22:00 hằng ngày)\n` +
      `Hãy đăng nhập bên dưới để mở khóa tư vấn cá nhân hóa và theo dõi đơn hàng nhé!`,
    lang,
  };
}
