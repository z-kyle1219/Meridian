import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  getToken,
  logoutAccount,
  readAccount,
  setToken,
  type AuthSession,
  type InterviewEvaluation,
} from "./api";
import { EMPTY_PROFILE, type InterviewResult, type Profile } from "./types";

const STORAGE_KEY = "jobhunter.state.v2";

export type SessionUser = { name: string; account?: string; id?: string; avatar?: string };

const avatarKey = (id: string) => `jobhunter.avatar.${id}`;

type Persisted = {
  profile?: Partial<Profile>;
  interview?: InterviewResult | null;
  evaluation?: InterviewEvaluation | null;
  compare?: string[];
  unlocked?: boolean;
  orderId?: string | null;
};

function load(userId: string): Persisted {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(`${STORAGE_KEY}.${userId}`);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Persisted) : {};
  } catch {
    // 手动改坏或隐私模式禁用存储时，退回空档案
    return {};
  }
}

type Ctx = {
  profile: Profile;
  setProfile: (next: Profile) => void;
  patch: (partial: Partial<Profile>) => void;
  interview: InterviewResult | null;
  setInterview: (next: InterviewResult | null) => void;
  evaluation: InterviewEvaluation | null;
  setEvaluation: (next: InterviewEvaluation | null) => void;
  compare: string[];
  toggleCompare: (id: string) => void;
  user: SessionUser | null;
  setUser: (next: SessionUser | null) => void;
  setAvatar: (avatar?: string) => void;
  signIn: (session: AuthSession) => void;
  signOut: () => void;
  unlocked: boolean;
  setUnlocked: (next: boolean) => void;
  orderId: string | null;
  setOrderId: (next: string | null) => void;
};

const ProfileContext = createContext<Ctx | null>(null);

export function ProfileProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<Profile>(EMPTY_PROFILE);
  const [interview, setInterview] = useState<InterviewResult | null>(null);
  const [evaluation, setEvaluation] = useState<InterviewEvaluation | null>(null);
  const [compare, setCompare] = useState<string[]>([]);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [unlocked, setUnlocked] = useState(false);
  const [orderId, setOrderId] = useState<string | null>(null);

  function restoreAccount(account: SessionUser | null) {
    const saved = account?.id ? load(account.id) : {};
    let avatar: string | undefined;
    if (account?.id) {
      try {
        avatar = window.localStorage.getItem(avatarKey(account.id)) ?? undefined;
      } catch {
        // Storage can be unavailable in private browsing.
      }
    }
    setUser(account && { ...account, avatar });
    setProfile({
      ...EMPTY_PROFILE,
      ...saved.profile,
      backendUserId: account?.id,
      backendProfileId: saved.profile?.profileReviewed ? saved.profile.backendProfileId : undefined,
      target: { ...EMPTY_PROFILE.target, ...saved.profile?.target },
    });
    setInterview(saved.interview ?? null);
    setEvaluation(saved.evaluation ?? null);
    setCompare(saved.compare ?? []);
    setUnlocked(saved.unlocked ?? false);
    setOrderId(saved.orderId ?? null);
  }

  // 任何一个状态变化都写回 localStorage，刷新页面不丢
  useEffect(() => {
    if (!user?.id) return;
    try {
      const data: Persisted = {
        profile,
        interview,
        evaluation,
        compare,
        unlocked,
        orderId,
      };
      window.localStorage.setItem(`${STORAGE_KEY}.${user.id}`, JSON.stringify(data));
    } catch {
      // 配额满 / 隐私模式：忽略，不影响当前会话
    }
  }, [profile, interview, evaluation, compare, user, unlocked, orderId]);

  // 有令牌就向后端确认一次：被吊销 / 过期的令牌不该继续显示成已登录
  useEffect(() => {
    const token = getToken();
    if (!token) return;
    let cancelled = false;
    readAccount()
      .then((account) => {
        if (cancelled || getToken() !== token) return;
        restoreAccount({
          name: account.display_name,
          account: account.email,
          id: account.id,
        });
      })
      .catch(() => {
        if (cancelled || getToken() !== token) return;
        setToken(null);
        restoreAccount(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const value = useMemo<Ctx>(
    () => ({
      profile,
      setProfile,
      patch: (partial) => setProfile((prev) => ({ ...prev, ...partial })),
      interview,
      setInterview,
      evaluation,
      setEvaluation,
      compare,
      toggleCompare: (id) =>
        setCompare((prev) =>
          prev.includes(id) ? prev.filter((x) => x !== id) : prev.length >= 4 ? prev : [...prev, id]
        ),
      user,
      setUser,
      setAvatar: (avatar) => {
        if (!user?.id) throw new Error("请先登录。");
        const key = avatarKey(user.id);
        if (avatar) window.localStorage.setItem(key, avatar);
        else window.localStorage.removeItem(key);
        setUser((current) => current && current.id === user.id ? { ...current, avatar } : current);
      },
      signIn: (session) => {
        setToken(session.access_token);
        const account: SessionUser = {
          name: session.user.display_name,
          account: session.user.email,
          id: session.user.id,
        };
        if (user?.id !== account.id) restoreAccount(account);
      },
      signOut: () => {
        void logoutAccount();
        setToken(null);
        restoreAccount(null);
      },
      unlocked,
      setUnlocked,
      orderId,
      setOrderId,
    }),
    [profile, interview, evaluation, compare, user, unlocked, orderId]
  );

  return <ProfileContext.Provider key={user?.id ?? "guest"} value={value}>{children}</ProfileContext.Provider>;
}

export function useProfile(): Ctx {
  const ctx = useContext(ProfileContext);
  if (!ctx) throw new Error("useProfile must be used inside <ProfileProvider>");
  return ctx;
}
