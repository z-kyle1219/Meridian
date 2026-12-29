import { useEffect, useState } from "react";
import * as resumeApi from "../../api/resume";
import type { Project } from "../../types/persona";
import type { JD, JDPreview, ResumeItem, ResumeVersion } from "../../types/resume";

export function useResume(token: string, projects: Project[]) {
  const [history, setHistory] = useState<ResumeVersion[]>([]);
  const [version, setVersion] = useState<ResumeVersion>();
  const [items, setItems] = useState<ResumeItem[]>([]);
  const [excluded, setExcluded] = useState<string[]>([]);
  const [unlocked, setUnlocked] = useState<string[]>([]);
  const [jds, setJds] = useState<JD[]>([]);
  const [preview, setPreview] = useState<JDPreview>();
  const [requirementDraft, setRequirementDraft] = useState({ required: "", preferred: "", focus: "" });
  const [masterId, setMasterId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  function selectVersion(next: ResumeVersion) {
    if (next.resume_type === "MASTER") setMasterId(next.id);
    setVersion(next);
    setItems(next.items);
    setUnlocked([]);
  }

  useEffect(() => {
    let active = true;
    Promise.all([resumeApi.listResumes(token), resumeApi.listJDs(token)])
      .then(([resumes, jdRows]) => {
        if (!active) return;
        setHistory(resumes);
        setMasterId(resumes.find(row => row.resume_type === "MASTER")?.id ?? "");
        if (resumes[0]) selectVersion(resumes[0]);
        setJds(jdRows);
      })
      .catch(err => {
        if (active) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      active = false;
    };
  }, [token]);

  async function run(op: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await op();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const dirty = Boolean(
    version &&
      (items.length !== version.items.length ||
        items.some((item, i) => item.text !== version.items[i].text || item.is_locked !== version.items[i].is_locked))
  );

  function editItem(itemId: string, patch: Partial<ResumeItem>) {
    setItems(rows => rows.map(row => (row.item_id === itemId ? { ...row, ...patch } : row)));
  }

  function toggleLock(item: ResumeItem) {
    const nextLocked = !item.is_locked;
    if (!nextLocked && version?.items.some(old => old.item_id === item.item_id && old.is_locked)) {
      setUnlocked(ids => (ids.includes(item.item_id) ? ids : [...ids, item.item_id]));
    }
    editItem(item.item_id, { is_locked: nextLocked });
  }

  function removeItem(itemId: string) {
    setItems(rows => (rows.length > 1 ? rows.filter(row => row.item_id !== itemId) : rows));
  }

  function toggleProjectIncluded(projectId: string, included: boolean) {
    setExcluded(ids => (included ? ids.filter(id => id !== projectId) : [...ids, projectId]));
  }

  async function generateMaster() {
    await run(async () => {
      const next = await resumeApi.generateResume(token, {
        resume_type: "MASTER",
        parent_version_id: version?.resume_type === "MASTER" ? version.id : undefined,
        project_ids: projects.filter(p => !excluded.includes(p.id)).map(p => p.id),
      });
      selectVersion(next);
      setHistory(rows => [next, ...rows]);
      setNotice("已生成新母版简历");
    });
  }

  async function saveNewVersion() {
    if (!version) return;
    if (items.some(item => !item.text.trim())) {
      setError("简历条目不能为空");
      return;
    }
    await run(async () => {
      const next = await resumeApi.saveResumeVersion(token, version.id, items, unlocked);
      selectVersion(next);
      setHistory(rows => [next, ...rows]);
      setNotice("已保存为不可变新版本");
    });
  }

  async function downloadPdf(versionId: string) {
    await run(async () => {
      const blob = await resumeApi.downloadResumePdf(token, versionId);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `meridian-${versionId}.pdf`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }

  async function previewJD(input: { company: string; title: string; text?: string; file?: File }) {
    await run(async () => {
      const result = input.file
        ? await resumeApi.previewJDScreenshot(token, input.file, input.company, input.title)
        : await resumeApi.previewJDText(token, {
            raw_text: input.text ?? "",
            company_name: input.company,
            job_title: input.title,
          });
      setPreview(result);
      const { required, preferred, focus } = result.parsed_requirements;
      setRequirementDraft({
        required: required.join("\n"),
        preferred: preferred.join("\n"),
        focus: focus.join("\n"),
      });
    });
  }

  async function confirmSaveJD() {
    if (!preview) return false;
    let ok = false;
    const lines = (v: string) => v.split("\n").map(l => l.trim()).filter(Boolean);
    await run(async () => {
      const saved = await resumeApi.saveJD(token, {
        preview_id: preview.preview_id,
        source_type: preview.source_type,
        company_name: preview.company_name,
        job_title: preview.job_title,
        raw_text: preview.raw_text,
        parsed_requirements: {
          required: lines(requirementDraft.required),
          preferred: lines(requirementDraft.preferred),
          focus: lines(requirementDraft.focus),
        },
      });
      setJds(rows => [saved, ...rows]);
      setPreview(undefined);
      setNotice("目标岗位已保存");
      ok = true;
    });
    return ok;
  }

  async function updateJDStatus(jdId: string, status: string) {
    await run(async () => {
      const saved = await resumeApi.updateJDStatus(token, jdId, status);
      setJds(rows => rows.map(row => (row.id === jdId ? saved : row)));
    });
  }

  async function tailorForJD(jd: JD) {
    if (!masterId) {
      setError("请先生成母版简历");
      return;
    }
    await run(async () => {
      const next = await resumeApi.generateResume(token, {
        resume_type: "TAILORED",
        target_jd_id: jd.id,
        parent_version_id: masterId,
        project_ids: projects.filter(p => !excluded.includes(p.id)).map(p => p.id),
      });
      setHistory(rows => [next, ...rows]);
      selectVersion(next);
      setNotice(`已生成「${jd.job_title}」定制简历`);
    });
  }

  return {
    history,
    version,
    items,
    excluded,
    jds,
    preview,
    setPreview,
    requirementDraft,
    setRequirementDraft,
    masterId,
    dirty,
    busy,
    error,
    notice,
    selectVersion,
    editItem,
    toggleLock,
    removeItem,
    toggleProjectIncluded,
    generateMaster,
    saveNewVersion,
    downloadPdf,
    previewJD,
    confirmSaveJD,
    updateJDStatus,
    tailorForJD,
  };
}
