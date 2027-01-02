import { useState } from "react";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/landing.css";
import { AuthView } from "./features/auth/AuthView";
import { useAuth } from "./features/auth/useAuth";
import { CompanionDrawer } from "./features/companion/CompanionDrawer";
import { useCompanion } from "./features/companion/useCompanion";
import { GrowthMemoryPage } from "./features/growth/GrowthMemoryPage";
import { QuickCaptureModal } from "./features/growth/QuickCaptureModal";
import { useGrowth } from "./features/growth/useGrowth";
import { MockInterviewPage } from "./features/interview/MockInterviewPage";
import { useInterview } from "./features/interview/useInterview";
import { OnboardingGate } from "./features/persona/OnboardingGate";
import { ProfileProjectsPage } from "./features/persona/ProfileProjectsPage";
import { ReviewDrawer } from "./features/persona/ReviewDrawer";
import { usePersona } from "./features/persona/usePersona";
import { ResumeTargetsPage } from "./features/resume/ResumeTargetsPage";
import { useResume } from "./features/resume/useResume";
import { AppShell, type WorkspaceRoom } from "./layouts/AppShell";

const ONBOARDING_SKIP_KEY = "meridian.onboarding.skipped";

export default function Meridian() {
  const auth = useAuth();
  if (!auth.token) {
    return (
      <AuthView
        registerMode={auth.registerMode}
        busy={auth.busy}
        error={auth.error}
        onSubmit={auth.submitAuth}
        onToggleMode={auth.toggleMode}
        onSetMode={auth.setMode}
      />
    );
  }
  return <AuthenticatedWorkspace token={auth.token} onLogout={auth.logout} />;
}

function AuthenticatedWorkspace({
  token,
  onLogout,
}: {
  token: string;
  onLogout: () => void;
}) {
  const [room, setRoom] = useState<WorkspaceRoom>("growth");
  const [reviewOpen, setReviewOpen] = useState(false);
  const [companionOpen, setCompanionOpen] = useState(false);
  const [quickCaptureOpen, setQuickCaptureOpen] = useState(false);
  const [onboardingDismissed, setOnboardingDismissed] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(ONBOARDING_SKIP_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [profileHintDismissed, setProfileHintDismissed] = useState(false);

  const persona = usePersona(token);
  const projects = persona.state?.profile.projects ?? [];
  const directions = Array.isArray(persona.state?.profile.target_directions)
    ? persona.state.profile.target_directions
    : [];

  const resume = useResume(token, projects);
  const interview = useInterview(token, () => void persona.refresh());
  const growth = useGrowth(token, () => void persona.refresh());
  const companion = useCompanion(token, () => {
    void persona.refresh();
    void growth.refresh();
  });

  const companionName = persona.state?.profile.companion_name?.trim() || "拾光";
  const pendingCount = persona.state?.queue.candidates.length ?? 0;
  const profileRevision = persona.state?.profile.revision ?? 0;
  const pendingCandidates = persona.state?.queue.candidates ?? [];

  const isColdStart =
    Boolean(persona.state) &&
    growth.loaded &&
    !onboardingDismissed &&
    profileRevision === 0 &&
    projects.length === 0 &&
    growth.logs.length === 0 &&
    pendingCount === 0;

  function dismissOnboarding() {
    setOnboardingDismissed(true);
    try {
      sessionStorage.setItem(ONBOARDING_SKIP_KEY, "1");
    } catch {
      // ignore storage failure
    }
  }

  function switchRoom(next: WorkspaceRoom) {
    setRoom(next);
    persona.setMessage("");
    persona.setError("");
  }

  return (
    <>
      <AppShell
        room={room}
        onSelectRoom={switchRoom}
        pendingCount={pendingCount}
        profileRevision={profileRevision}
        companionName={companionName}
        companionOpen={companionOpen}
        onOpenCompanion={() => setCompanionOpen(true)}
        reviewOpen={reviewOpen}
        onOpenReview={() => setReviewOpen(true)}
        onOpenQuickCapture={() => setQuickCaptureOpen(true)}
        onLogout={onLogout}
      >
        {persona.error && (
          <div className="banner-error" role="alert">
            <span>{persona.error}</span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => persona.setError("")}
            >
              关闭
            </button>
          </div>
        )}
        {persona.message && (
          <div className="banner-notice" role="status">
            <span>{persona.message}</span>
            <div className="actions-row">
              {pendingCount > 0 && (
                <button
                  type="button"
                  className="btn btn-mint btn-sm"
                  onClick={() => setReviewOpen(true)}
                >
                  打开 AI 整理箱
                </button>
              )}
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => persona.setMessage("")}
              >
                关闭
              </button>
            </div>
          </div>
        )}

        {isColdStart ? (
          <OnboardingGate
            persona={persona}
            companionName={companionName}
            onOpenCompanion={() => {
              dismissOnboarding();
              setCompanionOpen(true);
            }}
            onSkip={dismissOnboarding}
            onFinish={() => {
              dismissOnboarding();
              setRoom("growth");
            }}
          />
        ) : (
          <>
            {room === "growth" &&
              profileRevision === 0 &&
              projects.length === 0 &&
              !profileHintDismissed && (
                <div className="flex items-center justify-between gap-3 flex-wrap px-4 py-2.5 rounded-xl bg-surface border border-hairline text-xs text-subink shadow-sm">
                  <span>
                    完善个人名片与代表作品后，可解锁定制简历与项目实证模拟面试。
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => switchRoom("persona")}
                    >
                      去完善名片
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setProfileHintDismissed(true)}
                    >
                      稍后
                    </button>
                  </div>
                </div>
              )}

            {room === "growth" && (
              <GrowthMemoryPage
                token={token}
                growth={growth}
                projects={projects}
                jds={resume.jds}
                pendingCandidates={pendingCandidates}
                personaBusy={persona.busy}
                onDecideMemory={(item, action) =>
                  void persona.decideSingle(item, action).then(() => void growth.refresh())
                }
                onOpenReview={() => setReviewOpen(true)}
              />
            )}
            {room === "persona" && (
              <ProfileProjectsPage
                token={token}
                persona={persona}
                onOpenReview={() => setReviewOpen(true)}
              />
            )}
            {room === "resume" && (
              <ResumeTargetsPage
                resume={resume}
                projects={projects}
                directions={directions}
                onGoToProjects={() => setRoom("persona")}
              />
            )}
            {room === "interview" && (
              <MockInterviewPage
                interview={interview}
                history={growth.interviews}
                version={resume.version}
                jds={resume.jds}
                spots={persona.state?.spots ?? []}
                busyVerify={persona.busy}
                onVerifySpot={spotId => void persona.requestSpotVerify(spotId)}
                onOpenReview={() => setReviewOpen(true)}
                onGoToResume={() => setRoom("resume")}
              />
            )}
          </>
        )}
      </AppShell>

      <QuickCaptureModal
        open={quickCaptureOpen}
        onClose={() => setQuickCaptureOpen(false)}
        token={token}
        jds={resume.jds}
        busy={growth.busy}
        onSubmit={async input => {
          const ok = await growth.addLog(input);
          if (ok) dismissOnboarding();
          return ok;
        }}
      />

      <CompanionDrawer
        open={companionOpen}
        onClose={() => setCompanionOpen(false)}
        token={token}
        companionName={companionName}
        companion={companion}
        pdfBusy={persona.busy}
        onRenameCompanion={persona.updateCompanionName}
        onUploadResumePdf={async file => {
          await persona.uploadResume(file);
        }}
      />

      {persona.state && (
        <ReviewDrawer
          open={reviewOpen}
          onClose={() => setReviewOpen(false)}
          queue={persona.state.queue}
          drafts={persona.candidateDrafts}
          setDrafts={persona.setCandidateDrafts}
          busy={persona.busy}
          onDecideSingle={(item, action) =>
            void persona.decideSingle(item, action).then(() => {
              if (item.kind === "MEMORY" || item.kind === "MEMORY_CHANGE") void growth.refresh();
            })
          }
          onConfirmAllFresh={() =>
            void persona.confirmAllFresh().then(() => void growth.refresh())
          }
          onResubmitStale={item => void persona.resubmitStaleCandidate(item)}
        />
      )}
    </>
  );
}
