import {
  AlertTriangle, Annoyed, Archive, ArrowDown, ArrowLeftRight, ArrowUp, BarChart3, Bell, Book, BookOpen, Calendar,
  Check, ChevronDown, ChevronLeft, ChevronRight, Circle, Clock, Cloud, Download, Droplet, ExternalLink, Eye, EyeOff,
  FileText, Flame, Frown, GripVertical, Heart, House, Info, Laugh, LayoutDashboard, Link2, ListChecks, Lock, LogOut,
  Equal, Mail, Meh, Menu, Moon, MoreHorizontal, OctagonAlert, Package, Pause, Pencil, Plus, Receipt, RotateCcw, Search, ShieldCheck,
  SlidersHorizontal, Smartphone, Smile, Sparkles, Star, Target, Trash2, TrendingUp, Undo2, Upload, Wallet, X, Zap,
  type LucideIcon,
} from "lucide-react";

const MAP = {
  home: House, wallet: Wallet, tasks: ListChecks, flame: Flame, target: Target, book: Book, heart: Heart,
  trend: TrendingUp, bookopen: BookOpen, receipt: Receipt, box: Package, chart: BarChart3, sliders: SlidersHorizontal,
  search: Search, bell: Bell, spark: Sparkles, plus: Plus, x: X, check: Check, chl: ChevronLeft, chr: ChevronRight,
  chd: ChevronDown, grip: GripVertical, zap: Zap, cal: Calendar, trash: Trash2, edit: Pencil, link: Link2,
  ext: ExternalLink, up: ArrowUp, down: ArrowDown, eye: Eye, eyeoff: EyeOff, lock: Lock, out: LogOut, dl: Download,
  ul: Upload, alert: AlertTriangle, clock: Clock, swap: ArrowLeftRight, more: MoreHorizontal, layout: LayoutDashboard,
  shield: ShieldCheck, menu: Menu, arch: Archive, pause: Pause, info: Info, dot: Circle, file: FileText, mail: Mail,
  stop: OctagonAlert, undo: Undo2, reset: RotateCcw, eq: Equal,
  phone: Smartphone, drop: Droplet, moon: Moon, star: Star, cloud: Cloud,
  m1: Frown, m2: Annoyed, m3: Meh, m4: Smile, m5: Laugh,
} satisfies Record<string, LucideIcon>;

export type IconName = keyof typeof MAP;

export function Icon({ name, size = 18, className = "" }: { name: IconName; size?: number; className?: string }) {
  const C = MAP[name];
  return <C className={`ico ${className}`} size={size} strokeWidth={1.8} aria-hidden="true" />;
}
