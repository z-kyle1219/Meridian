import { useState } from "react";
import "./styles/tokens.css";
import "./styles/base.css";
import { AuthView } from "./features/auth/AuthView";
import { useAuth } from "./features/auth/useAuth";
import { GrowthMemoryPage } from "./features/growth/GrowthMemoryPage";
import { useGrowth } from "./features/growth/useGrowth";
import { MockInterviewPage } from "./features/interview/MockInterviewPage";
import { useInterview } from "./features/interview/useInterview";
import { ProfileProjectsPage } from "./features/persona/ProfileProjectsPage";
import { ReviewDrawer } from "./features/persona/ReviewDrawer";
import { usePersona } from "./features/persona/usePersona";
import { ResumeTargetsPage } from "./features/resume/ResumeTargetsPage";
import { useResume } from "./features/resume/useResume";
import { AppShell, type WorkspaceRoom } from "./layouts/AppShell";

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
  const [room, setRoom] = useState<WorkspaceRoom>("persona");
  const [reviewOpen, setReviewOpen] = useState(false);

  const persona = usePersona(token);
  const projects = persona.state?.profile.projects ?? [];
  const directions = Array.isArray(persona.state?.profile.target_directions)
    ? persona.state.profile.target_directions
    : [];

  const resume = useResume(token, projects);
  const interview = useInterview(token, () => void persona.refresh());
  const growth = useGrowth(token, () => void persona.refresh());

  const pendingCount = persona.state?.queue.candidates.length ?? 0;
  const profileRevision = persona.state?.profile.revision ?? 0;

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
        reviewOpen={reviewOpen}
        onOpenReview={() => setReviewOpen(true)}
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
                  去核对（{pendingCount}）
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

        {room === "persona" && (
          <ProfileProjectsPage persona={persona} onOpenReview={() => setReviewOpen(true)} />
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
            version={resume.version}
            jds={resume.jds}
            spots={persona.state?.spots ?? []}
            busyVerify={persona.busy}
            onVerifySpot={spotId => void persona.requestSpotVerify(spotId)}
            onOpenReview={() => setReviewOpen(true)}
            onGoToResume={() => setRoom("resume")}
          />
        )}
        {room === "growth" && (
          <GrowthMemoryPage
            growth={growth}
            jds={resume.jds}
            onOpenReview={() => setReviewOpen(true)}
          />
        )}
      </AppShell>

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
              if (
                item.kind === "MEMORY" ||
                item.kind === "MEMORY_CHANGE" ||
                item.kind === "SPOT_UPDATE"
              ) {
                void growth.refresh();
              }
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
