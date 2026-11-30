import {
  Apple,
  Carrot,
  Check,
  Coffee,
  Dumbbell,
  Moon,
  Soup,
  Wheat,
  type LucideIcon,
  type LucideProps,
} from "lucide-react";
import type { Meal } from "../api";

export {
  Beef as ProteinIcon,
  Camera as CameraIcon,
  CalendarDays as CalendarIcon,
  History as HistoryIcon,
  CalendarDays as DaysIcon,
  ChevronLeft as ChevronLeftIcon,
  ChevronRight as ChevronIcon,
  CircleCheck as OkIcon,
  ClipboardList as PlannedIcon,
  Download as DownloadIcon,
  Droplet as FatIcon,
  Flame as FlameIcon,
  House as HomeIcon,
  PanelRightClose as CollapseIcon,
  Pencil as EditIcon,
  Plus as PlusIcon,
  SendHorizontal as SendIcon,
  ShoppingBag as EmptyBagIcon,
  ShoppingBasket as BasketIcon,
  ShoppingCart as CartIcon,
  Sparkles as SparkIcon,
  Store as StoreIcon,
  Trash2 as TrashIcon,
  TrendingUp as TrendIcon,
  TriangleAlert as WarnIcon,
  User as UserIcon,
  Wallet as WalletIcon,
  Wheat as CarbsIcon,
  X as CloseIcon,
} from "lucide-react";

export const CheckIcon = (props: LucideProps) => <Check strokeWidth={3} {...props} />;

export const MEAL_ICONS: Record<Meal, LucideIcon> = {
  breakfast: Coffee,
  lunch: Soup,
  snack: Apple,
  dinner: Moon,
};

export const CATEGORY_ICONS: Record<string, LucideIcon> = {
  perishable: Carrot,
  pantry: Wheat,
  supplement: Dumbbell,
};

/** Small rounded cajá-tinted square holding an icon, used for meals and categories. */
export function IconBadge({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <span className="icon-badge" aria-hidden="true">
      <Icon size={18} />
    </span>
  );
}
