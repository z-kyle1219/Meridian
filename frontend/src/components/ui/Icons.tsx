import type { LucideProps } from "lucide-react";
import {
  ArrowDown,
  ArrowRight,
  Calendar,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Compass,
  Download,
  FileText,
  Image as ImageIcon,
  Inbox,
  Lock,
  LogOut,
  MessageSquare,
  Pause,
  Pencil,
  Pin,
  Play,
  Plus,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Square,
  Trash2,
  Unlock,
  Upload,
  UserRound,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";

type IconProps = LucideProps;
const baseProps = { strokeWidth: 1.9, "aria-hidden": true as const };

export const IconUser = (p: IconProps) => <UserRound {...baseProps} size={16} {...p} />;
export const IconFileText = (p: IconProps) => <FileText {...baseProps} size={16} {...p} />;
export const IconForum = (p: IconProps) => <MessageSquare {...baseProps} size={16} {...p} />;
export const IconSparkles = (p: IconProps) => <Sparkles {...baseProps} size={16} {...p} />;
export const IconFactCheck = (p: IconProps) => <ClipboardCheck {...baseProps} size={16} {...p} />;
export const IconCheck = (p: IconProps) => <Check {...baseProps} size={16} {...p} />;
export const IconClose = (p: IconProps) => <X {...baseProps} size={16} {...p} />;
export const IconLock = (p: IconProps) => <Lock {...baseProps} size={16} {...p} />;
export const IconUnlock = (p: IconProps) => <Unlock {...baseProps} size={16} {...p} />;
export const IconEdit = (p: IconProps) => <Pencil {...baseProps} size={16} {...p} />;
export const IconTrash = (p: IconProps) => <Trash2 {...baseProps} size={16} {...p} />;
export const IconUpload = (p: IconProps) => <Upload {...baseProps} size={16} {...p} />;
export const IconDownload = (p: IconProps) => <Download {...baseProps} size={16} {...p} />;
export const IconSend = (p: IconProps) => <Send {...baseProps} size={16} {...p} />;
export const IconPlus = (p: IconProps) => <Plus {...baseProps} size={16} {...p} />;
export const IconStop = (p: IconProps) => <Square {...baseProps} size={14} {...p} />;
export const IconRefresh = (p: IconProps) => <RefreshCw {...baseProps} size={16} {...p} />;
export const IconSearch = (p: IconProps) => <Search {...baseProps} size={16} {...p} />;
export const IconLogOut = (p: IconProps) => <LogOut {...baseProps} size={16} {...p} />;
export const IconInbox = (p: IconProps) => <Inbox {...baseProps} size={16} {...p} />;
export const IconPin = (p: IconProps) => <Pin {...baseProps} size={16} {...p} />;
export const IconCalendar = (p: IconProps) => <Calendar {...baseProps} size={16} {...p} />;
export const IconArrowRight = (p: IconProps) => <ArrowRight {...baseProps} size={16} {...p} />;
export const IconArrowDown = (p: IconProps) => <ArrowDown {...baseProps} size={16} {...p} />;
export const IconPlay = (p: IconProps) => <Play {...baseProps} size={15} {...p} />;
export const IconPause = (p: IconProps) => <Pause {...baseProps} size={15} {...p} />;
export const IconVolumeOn = (p: IconProps) => <Volume2 {...baseProps} size={15} {...p} />;
export const IconVolumeOff = (p: IconProps) => <VolumeX {...baseProps} size={15} {...p} />;
export const IconCompass = (p: IconProps) => <Compass {...baseProps} size={16} {...p} />;
export const IconImage = (p: IconProps) => <ImageIcon {...baseProps} size={16} {...p} />;
export const IconCamera = (p: IconProps) => <Camera {...baseProps} size={15} {...p} />;
export const IconChevronLeft = (p: IconProps) => <ChevronLeft {...baseProps} size={20} {...p} />;
export const IconChevronRight = (p: IconProps) => <ChevronRight {...baseProps} size={20} {...p} />;
