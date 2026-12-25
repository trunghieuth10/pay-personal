import React from 'react';
import {
  Baby,
  Banknote,
  Briefcase,
  Building2,
  Car,
  Coffee,
  Coins,
  CreditCard,
  Dog,
  Dumbbell,
  FileText,
  Film,
  Gamepad2,
  Gift,
  GraduationCap,
  HeartHandshake,
  HeartPulse,
  Home,
  Landmark,
  Layers,
  Music,
  PiggyBank,
  Plane,
  PlusCircle,
  Receipt,
  Shirt,
  ShoppingBasket,
  ShoppingCart,
  Smartphone,
  Sparkles,
  Tag,
  TrendingUp,
  Users,
  Utensils,
  Wallet,
  Wifi,
  Zap,
  type LucideIcon,
} from 'lucide-react';

export interface CategoryIconOption {
  id: string;
  label: string;
  Icon: LucideIcon;
}

export const CATEGORY_ICON_OPTIONS: CategoryIconOption[] = [
  // Chi tiêu - sinh hoạt
  { id: 'receipt', label: 'Hóa đơn / Chi tiêu', Icon: Receipt },
  { id: 'shopping-basket', label: 'Chợ, siêu thị', Icon: ShoppingBasket },
  { id: 'utensils', label: 'Ăn uống', Icon: Utensils },
  { id: 'coffee', label: 'Cà phê / Đồ uống', Icon: Coffee },
  { id: 'car', label: 'Di chuyển / Xe', Icon: Car },
  { id: 'plane', label: 'Du lịch', Icon: Plane },
  // Chi phí phát sinh
  { id: 'layers', label: 'Phát sinh / Khác', Icon: Layers },
  { id: 'shopping-cart', label: 'Mua sắm', Icon: ShoppingCart },
  { id: 'shirt', label: 'Quần áo', Icon: Shirt },
  { id: 'film', label: 'Giải trí / Phim', Icon: Film },
  { id: 'gamepad-2', label: 'Game', Icon: Gamepad2 },
  { id: 'music', label: 'Âm nhạc', Icon: Music },
  { id: 'sparkles', label: 'Làm đẹp', Icon: Sparkles },
  { id: 'heart-pulse', label: 'Sức khỏe', Icon: HeartPulse },
  { id: 'dumbbell', label: 'Thể thao', Icon: Dumbbell },
  { id: 'heart-handshake', label: 'Từ thiện', Icon: HeartHandshake },
  { id: 'gift', label: 'Quà tặng / Hiếu hỉ', Icon: Gift },
  // Chi phí cố định
  { id: 'home', label: 'Nhà cửa', Icon: Home },
  { id: 'file-text', label: 'Hóa đơn định kỳ', Icon: FileText },
  { id: 'zap', label: 'Điện / Nước', Icon: Zap },
  { id: 'wifi', label: 'Internet', Icon: Wifi },
  { id: 'smartphone', label: 'Điện thoại', Icon: Smartphone },
  { id: 'users', label: 'Gia đình / Người thân', Icon: Users },
  { id: 'baby', label: 'Con cái', Icon: Baby },
  { id: 'dog', label: 'Thú cưng', Icon: Dog },
  // Đầu tư - tiết kiệm
  { id: 'piggy-bank', label: 'Tiết kiệm', Icon: PiggyBank },
  { id: 'trending-up', label: 'Đầu tư', Icon: TrendingUp },
  { id: 'graduation-cap', label: 'Học tập', Icon: GraduationCap },
  { id: 'building-2', label: 'Bất động sản / Công ty', Icon: Building2 },
  { id: 'landmark', label: 'Ngân hàng', Icon: Landmark },
  { id: 'credit-card', label: 'Thẻ tín dụng', Icon: CreditCard },
  // Thu nhập
  { id: 'wallet', label: 'Thu nhập / Ví', Icon: Wallet },
  { id: 'banknote', label: 'Lương & thưởng', Icon: Banknote },
  { id: 'briefcase', label: 'Kinh doanh', Icon: Briefcase },
  { id: 'coins', label: 'Hoàn tiền / Lãi', Icon: Coins },
  { id: 'plus-circle', label: 'Thu nhập khác', Icon: PlusCircle },
  { id: 'tag', label: 'Nhãn chung', Icon: Tag },
];

const ICON_MAP = new Map<string, LucideIcon>(
  CATEGORY_ICON_OPTIONS.map((opt) => [opt.id, opt.Icon]),
);

const DEFAULT_ICON_BY_NAME: Array<[RegExp, string]> = [
  [/chợ|siêu thị/i, 'shopping-basket'],
  [/cà phê|cafe|coffee|trà sữa/i, 'coffee'],
  [/ăn uống|ăn|nhà hàng/i, 'utensils'],
  [/di chuyển|xe|xăng|grab/i, 'car'],
  [/du lịch|máy bay|khách sạn/i, 'plane'],
  [/chi tiêu|sinh hoạt/i, 'receipt'],
  [/mua sắm|shopping/i, 'shopping-cart'],
  [/quần áo|thời trang/i, 'shirt'],
  [/giải trí|phim/i, 'film'],
  [/làm đẹp|spa|mỹ phẩm/i, 'sparkles'],
  [/sức khỏe|y tế|thuốc|bệnh viện/i, 'heart-pulse'],
  [/thể thao|gym/i, 'dumbbell'],
  [/từ thiện|quyên góp/i, 'heart-handshake'],
  [/quà|hiếu hỉ|sinh nhật/i, 'gift'],
  [/phát sinh/i, 'layers'],
  [/hóa đơn|bill/i, 'file-text'],
  [/điện|nước/i, 'zap'],
  [/internet|wifi|mạng/i, 'wifi'],
  [/điện thoại|sim/i, 'smartphone'],
  [/nhà cửa|thuê nhà|cố định/i, 'home'],
  [/người thân|gia đình/i, 'users'],
  [/con cái|trẻ em|sữa/i, 'baby'],
  [/thú cưng|pet/i, 'dog'],
  [/tiết kiệm/i, 'piggy-bank'],
  [/đầu tư|chứng khoán|vàng/i, 'trending-up'],
  [/học tập|giáo dục|khóa học/i, 'graduation-cap'],
  [/lương|thưởng/i, 'banknote'],
  [/kinh doanh|bán hàng/i, 'briefcase'],
  [/hoàn tiền|lãi|cashback/i, 'coins'],
  [/thu nhập khác/i, 'plus-circle'],
  [/thu nhập/i, 'wallet'],
];

export function resolveCategoryIconId(icon?: string | null, name?: string | null): string {
  const clean = (icon || '').trim().toLowerCase();
  if (clean && ICON_MAP.has(clean)) return clean;
  if (name) {
    for (const [re, id] of DEFAULT_ICON_BY_NAME) {
      if (re.test(name)) return id;
    }
  }
  return 'tag';
}

export function CategoryIcon({
  name,
  categoryName,
  size = 15,
  color,
  strokeWidth = 2,
}: {
  name?: string | null;
  categoryName?: string | null;
  size?: number;
  color?: string;
  strokeWidth?: number;
}) {
  const id = resolveCategoryIconId(name, categoryName);
  const Icon = ICON_MAP.get(id) || Tag;
  return <Icon size={size} color={color} strokeWidth={strokeWidth} aria-hidden="true" />;
}
