import { useEffect, useState } from "react";
import UserBlock from "./UserBlock";
import LoginModal from "./LoginModal";
import type { Route } from "../App";

type Props = {
  go: (r: Route) => void;
};

/**
 * 全流程常驻的账户入口。
 * 挂在路由之外，开场、上传、简历、岗位、面试、报告、购买……任何一屏右上角都在。
 * 滚动后收成纯头像圆，减少对正文的遮挡，但仍然一点就开。
 */
export default function AccountDock({ go }: Props) {
  const [login, setLogin] = useState(false);
  const [stuck, setStuck] = useState(false);

  useEffect(() => {
    const onScroll = () => setStuck(window.scrollY > 16);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <>
      <div className={`account-dock${stuck ? " is-stuck" : ""}`}>
        <UserBlock onLogin={() => setLogin(true)} go={go} />
      </div>

      <LoginModal
        open={login}
        onClose={() => setLogin(false)}
        onNext={() => {
          setLogin(false);
          go("personal-space");
        }}
      />
    </>
  );
}
