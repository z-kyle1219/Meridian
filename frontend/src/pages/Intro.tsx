import type { CSSProperties } from "react";
import FlipWord from "../components/FlipWord";
import AuthForm from "../components/AuthForm";
import type { Route } from "../App";

type Props = {
  onEnter: () => void;
  go: (r: Route) => void;
};

const STEPS = [
  {
    no: "01",
    title: "上传简历",
    body: "解析出技能、经历和可以引用的证据，而不是一句「熟悉 React」。",
  },
  {
    no: "02",
    title: "核对岗位",
    body: "先确认它还在招，再逐条说明命中什么、缺什么、缺口在哪一栏。",
  },
  {
    no: "03",
    title: "练一场",
    body: "按你的简历和 JD 追问，答完给一份能照着改的报告。",
  },
];

const BRAND = "JOB HUNTER";
const BRAND_BEATS = [0, 1, 3, 5, 7, 9, 10, 11, 12];
const ENTER_INTERVAL = 80;

function enterAt(beat: number): CSSProperties {
  return { animationDelay: `${beat * ENTER_INTERVAL}ms` };
}

export default function Intro({ go }: Props) {

  return (
    <div className="shell intro" id="main">
      <header className="top intro-top">
        <div className="row" style={{ gap: 12 }}>
          <span className="brand-mark" aria-hidden="true" />
          <span className="mono intro-brand">
            <span className="intro-brand-label">{BRAND}</span>
            <span aria-hidden="true">
              {Array.from(BRAND.replace(" ", "")).map((letter, index) => (
                <span key={index} className={`intro-enter intro-letter${index === 3 ? " word-start" : ""}`}
                  style={enterAt(BRAND_BEATS[index])}>{letter}</span>
              ))}
            </span>
          </span>
        </div>
      </header>

      <section className="hero">
        <div className="hero-body">
          <div className="intro-enter" style={enterAt(2)}>
            <span className="eyebrow intro-badge"><span>求职决策与执行平台</span></span>
          </div>

          <h1 className="word" aria-label={BRAND}>
            <span className="intro-enter" style={enterAt(4)} aria-hidden="true">
              <FlipWord text="JOB" delay={4 * ENTER_INTERVAL} />
            </span>
            <span className="intro-enter" style={enterAt(6)} aria-hidden="true">
              <FlipWord text="HUNTER" delay={6 * ENTER_INTERVAL} step={62} />
            </span>
          </h1>

          <div className="hero-tail">
            <p className="lead intro-enter" style={enterAt(8)}>
              简历、岗位、面试，一条线。每屏只回答一个问题，每个结论都能翻到依据。
            </p>

            <div className="scroll-cue intro-enter" style={enterAt(13)} aria-hidden="true">
              <span className="cue-line" />
              向下看它怎么工作
            </div>
          </div>
        </div>
      </section>

      <section className="steps">
        <div className="eyebrow">三块，一条线</div>
        <div className="grid3 mt-16">
          {STEPS.map((s) => (
            <div key={s.no}>
              <div className="num step-no">{s.no}</div>
              <h3 className="h3 mt-8">{s.title}</h3>
              <p className="small mt-8">{s.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="auth-sec">
        <div className="eyebrow">登录 / 注册</div>
        <h2 className="h2 mt-8">先有账号，档案才存得住。</h2>

        <div className="auth-wrap mt-24">
          <AuthForm onNext={() => go("personal-space")} />
        </div>
      </section>

      <section className="enter">
        <div>
          <div className="eyebrow on-ink">还没准备好</div>
          <p className="h2 mt-8">先去看看三个板块，随时能回来。</p>
        </div>
        <button className="pill y" type="button" onClick={() => go("home")}>
          跳过，先看主页
        </button>
      </section>
    </div>
  );
}
