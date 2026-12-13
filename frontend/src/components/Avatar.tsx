import type { SessionUser } from "../store";

export default function Avatar({ user, large = false }: { user: SessionUser; large?: boolean }) {
  const hue = Array.from(user.id ?? user.account ?? user.name).reduce(
    (value, character) => (value * 31 + (character.codePointAt(0) ?? 0)) % 360, 0,
  );
  return (
    <span className={large ? "avatar lg" : "avatar"} aria-hidden="true"
      style={{ backgroundColor: `hsl(${hue} 50% 34%)`, color: "#fff" }}>
      {user.avatar
        ? <img src={user.avatar} alt="" />
        : Array.from(user.name.trim())[0]?.toLocaleUpperCase() || "?"}
    </span>
  );
}
