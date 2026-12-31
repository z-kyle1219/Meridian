import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  IconArrowDown,
  IconArrowRight,
  IconCompass,
  IconPause,
  IconPlay,
  IconVolumeOff,
  IconVolumeOn,
} from "../../components/ui/Icons";
import { AuthDrawer } from "./AuthDrawer";

const stages = [
  {
    step: "01 · 水下蓄势",
    title: "我的空间 · 长期成长记忆",
    desc: "像发动态一样随手记下今日排障、灵感与复盘。AI 在后台静默提炼长期记忆，由你亲手就地轻确认入库，52 周热力图与时间轴见证每一次生长。",
    foot: "微日记 · 语义向量检索 · 52 周热力图",
  },
  {
    step: "02 · 实证为翼",
    title: "作品墙与千岗千面定制简历",
    desc: "绑定 GitHub 或源码包完成静态扫描，让项目自带代码级实证徽章。粘贴心仪岗位 JD，一键从母版重排最匹配的亮点并导出 A4 一页高清 PDF。",
    foot: "源码静态扫描 · JD 匹配分 · A4 定制 PDF",
  },
  {
    step: "03 · 破浪见光",
    title: "影子考官 · 深度追问与盲区闭环",
    desc: "顺着你的真实项目发起三层递进追问，精准捕获知识盲区并安排后续复测巩固。把紧张留在这里，把胸有成竹带进真正的终面房间。",
    foot: "三层深度追问 · 考官复盘 · 盲区复测闭环",
  },
];

export function AuthView({
  registerMode,
  busy,
  error,
  onSubmit,
  onToggleMode,
  onSetMode,
}: {
  registerMode: boolean;
  busy: boolean;
  error: string;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onToggleMode: () => void;
  onSetMode: (nextRegister: boolean) => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(Boolean(error));
  const [playing, setPlaying] = useState(true);
  const [soundOn, setSoundOn] = useState(false);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    if (error) setDrawerOpen(true);
  }, [error]);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const video = videoRef.current;
    if (reduced && video) {
      video.pause();
      setPlaying(false);
    }

    const observer = new IntersectionObserver(
      entries => {
        entries.forEach(entry => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-inview");
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12 }
    );
    const nodes = document.querySelectorAll(".landing-reveal");
    nodes.forEach(el => observer.observe(el));

    function onScroll() {
      if (reduced || !video) return;
      const y = window.scrollY;
      if (y < window.innerHeight * 1.2) {
        video.style.transform = `scale(${(1.02 + y * 0.00018).toFixed(4)}) translate3d(0, ${(y * 0.14).toFixed(1)}px, 0)`;
      }
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  function openAuth(nextRegister: boolean) {
    onSetMode(nextRegister);
    setDrawerOpen(true);
  }

  function handleTogglePlay() {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      void video.play();
      setPlaying(true);
    } else {
      video.pause();
      setPlaying(false);
    }
  }

  function handleToggleSound() {
    const video = videoRef.current;
    if (!video) return;
    const next = !soundOn;
    video.muted = !next;
    setSoundOn(next);
  }

  return (
    <div className="landing-page" id="top">
      <header className="landing-topbar">
        <div className="landing-topbar-inner">
          <a href="#top" className="landing-brand">
            <span className="landing-brand-mark" aria-hidden="true">
              <IconCompass size={16} />
            </span>
            <span className="landing-brand-text">
              <span className="landing-brand-name">Meridian</span>
              <span className="landing-brand-sub">子午线 · 个人成长空间</span>
            </span>
          </a>

          <nav className="landing-nav" aria-label="首页导览">
            <a href="#top" className="is-active">首页</a>
            <a href="#story">理念</a>
            <a href="#stages">我的空间</a>
            <a href="#stages">代码实证</a>
            <a href="#stages">影子考官</a>
          </nav>

          <div className="landing-nav-actions">
            <button type="button" className="landing-btn-ghost" onClick={() => openAuth(false)}>
              登录
            </button>
            <button type="button" className="landing-btn-cta" onClick={() => openAuth(true)}>
              开启空间
            </button>
          </div>
        </div>
      </header>

      <main id="main">
        <section className="landing-hero">
          <video
            ref={videoRef}
            className="landing-hero-video"
            src="/media/humpback-dawn.mp4"
            poster="/media/humpback-poster.jpg"
            autoPlay
            loop
            muted
            playsInline
            preload="auto"
            onTimeUpdate={event => {
              const el = event.currentTarget;
              if (el.duration) setProgress((el.currentTime / el.duration) * 100);
            }}
          />

          <div className="landing-hero-inner">
            <div className="landing-hero-copy">
              <h1>
                潜行深海
                <br />
                破浪见光
              </h1>
              <p>
                把每一次日常排障、源码实证与模拟面试沉淀成自己的经纬。
                <br />
                不迎合空洞模板，只让真实成长成为你推开理想大门的底气。
              </p>
              <div className="landing-hero-btns">
                <button type="button" className="landing-pill-solid" onClick={() => openAuth(true)}>
                  <span>开启我的空间</span>
                  <IconArrowRight size={16} />
                </button>
                <button type="button" className="landing-pill-glass" onClick={() => openAuth(false)}>
                  <span>登录工作台</span>
                </button>
              </div>
            </div>
          </div>

          <div className="landing-hero-controls">
            <div className="landing-ctrl-left">
              <button
                type="button"
                className="landing-circle-btn"
                onClick={handleTogglePlay}
                aria-label={playing ? "暂停背景视频" : "播放背景视频"}
                title={playing ? "暂停" : "播放"}
              >
                {playing ? <IconPause size={14} /> : <IconPlay size={14} />}
              </button>
              <button
                type="button"
                className="landing-circle-btn"
                onClick={handleToggleSound}
                aria-label={soundOn ? "关闭海浪环境音" : "开启海浪环境音"}
                title={soundOn ? "关闭声音" : "开启声音"}
              >
                {soundOn ? <IconVolumeOn size={15} /> : <IconVolumeOff size={15} />}
              </button>
              <span className="landing-ctrl-caption">
                {soundOn ? "立体声海浪与破水原声已开启" : "点击开启立体声海浪与破水原声"}
              </span>
            </div>

            <a href="#story" className="landing-scroll-cue">
              <span>向下滚动，继续探索</span>
              <IconArrowDown size={15} />
            </a>
          </div>

          <div className="landing-progress" aria-hidden="true">
            <div className="landing-progress-fill" style={{ width: `${progress}%` }} />
          </div>
        </section>

        <section className="landing-manifesto landing-reveal" id="story">
          <h2>
            每一场令人屏息的跃出，
            <br />
            都始于水下漫长而安静的潜行
          </h2>
          <p>
            求职季最容易让人动摇的，往往不是能力不足，而是努力太散、看不见自己的轨迹。Meridian
            把你的日常复盘、真实代码仓实证、岗位定制简历与高压模拟面试连成一条清澈闭环——让你真正看见自己，带着笃定上场。
          </p>
        </section>

        <section className="landing-stages" id="stages">
          <div className="landing-stages-grid">
            {stages.map((item, idx) => (
              <article
                key={item.step}
                className={`landing-stage-card landing-reveal landing-delay-${idx}`}
              >
                <div>
                  <div className="landing-stage-step mono">{item.step}</div>
                  <h3>{item.title}</h3>
                  <p>{item.desc}</p>
                </div>
                <div className="landing-stage-foot">{item.foot}</div>
              </article>
            ))}
          </div>

          <div className="landing-climax landing-reveal">
            <div>
              <h2>浪尖已起，这一次，带着底气出发</h2>
              <p>
                一分钟温和启程：和 AI 聊两句建档、导入旧简历 PDF，或直接走进你的空白成长空间写下第一笔。
              </p>
            </div>
            <div className="landing-hero-btns" style={{ marginTop: 0 }}>
              <button type="button" className="landing-pill-solid" onClick={() => openAuth(true)}>
                免费注册体验
              </button>
              <button type="button" className="landing-pill-glass" onClick={() => openAuth(false)}>
                已有账号登录
              </button>
            </div>
          </div>
        </section>
      </main>

      <AuthDrawer
        open={drawerOpen}
        registerMode={registerMode}
        busy={busy}
        error={error}
        onClose={() => setDrawerOpen(false)}
        onSubmit={onSubmit}
        onToggleMode={onToggleMode}
      />
    </div>
  );
}
