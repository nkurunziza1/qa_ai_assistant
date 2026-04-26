import {
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import {
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import {
  SignedIn,
  SignedOut,
  SignIn,
  UserButton,
  useAuth,
} from "@clerk/clerk-react";
import {
  ArrowLeft,
  CalendarDays,
  ChevronDown,
  ChevronUp,
  ChevronsUpDown,
  FolderGit2,
  Github,
  Loader2,
  Plus,
  SquarePen,
  Search,
  Send,
  Sparkles,
  X,
} from "lucide-react";

import {
  createProject,
  getAnalysisById,
  getGithubOAuthUrl,
  listAnalyses,
  listBranches,
  listProjects,
  listRepos,
  streamAnalysisFollowUp,
  streamAnalyzeProject,
} from "./lib/api";
import { Button } from "./components/atoms/button";
import { Card } from "./components/atoms/card";
import { ThemeToggle } from "./components/molecules/theme-toggle";
import { ChatMarkdown } from "./components/molecules/chat-markdown";
import { AnalysisView } from "./components/organisms/analysis-view";

type Project = {
  id: string;
  name: string;
  repo_full_name: string;
  branch: string;
};
type AnalysisItem = {
  id: string;
  commit_sha: string;
  commit_message?: string;
  created_at: string;
  generation_status?: string | null;
};

const ANALYSES_CACHE_TTL_MS = 45_000;

function analysisListLabel(item: AnalysisItem) {
  if (item.generation_status === "streaming") {
    return {
      primary: "Generating plan…",
      secondary: item.commit_sha.slice(0, 8),
    };
  }
  const hash = item.commit_sha.slice(0, 8);
  const msg = item.commit_message?.trim();
  if (msg) {
    const short = msg.length > 72 ? `${msg.slice(0, 69)}…` : msg;
    return { primary: short, secondary: hash };
  }
  return { primary: hash, secondary: null as string | null };
}

function analysisDocSubtitle(analysis: {
  commit_sha?: string;
  commit_message?: string;
}) {
  const hash = analysis.commit_sha?.slice(0, 8) ?? "";
  const msg = (analysis.commit_message as string | undefined)?.trim();
  if (msg) {
    const short = msg.length > 80 ? `${msg.slice(0, 77)}…` : msg;
    return `${short} (${hash})`;
  }
  return hash;
}

function LoadingBlock({ label }: { label: string }) {
  return (
    <div className="flex flex-1 min-h-[140px] items-center justify-center gap-2.5 px-4 text-sm text-muted-foreground">
      <Loader2
        className="h-5 w-5 animate-spin shrink-0 text-primary"
        aria-hidden
      />
      <span>{label}</span>
    </div>
  );
}

function slugify(value: string) {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function analysisRouteToken(item: AnalysisItem) {
  return `${item.commit_sha.slice(0, 8)}-${item.id.slice(-6)}`;
}

function analysisIdFromToken(token: string) {
  const parts = token.split("-");
  return parts[parts.length - 1] || token;
}

/** Display label from project name (e.g. elearning → Elearning). */
function formatProjectTitle(name: string) {
  const t = name.trim();
  if (!t) return t;
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** Fallback when the project record is not loaded yet (slug from URL only). */
function titleFromUrlSlug(slug: string) {
  return slug
    .split("-")
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(" ");
}

function headerBreadcrumbText(
  segments: string[],
  projectSlug: string | undefined,
  analysisToken: string | undefined,
  selectedProject: Project | null,
  selectedAnalysis: { commit_sha?: string; commit_message?: string } | null,
) {
  const first = segments[0];
  if (first === "new") return "Create project";
  if (!projectSlug) return "Projects";

  const projectLabel = selectedProject
    ? formatProjectTitle(selectedProject.name)
    : titleFromUrlSlug(projectSlug);
  if (!analysisToken) return projectLabel;
  if (analysisToken === "generating") {
    return `${projectLabel} / New analysis`;
  }

  const dash = analysisToken.indexOf("-");
  const commitFromUrl =
    dash !== -1 ? analysisToken.slice(0, dash) : analysisToken.slice(0, 8);
  const commitShort =
    selectedAnalysis?.commit_sha?.slice(0, 8) ?? commitFromUrl;
  const msg = selectedAnalysis?.commit_message?.trim();
  if (msg) {
    const shortMsg = msg.length > 40 ? `${msg.slice(0, 37)}…` : msg;
    return `${projectLabel} / ${shortMsg} (${commitShort})`;
  }
  return `${projectLabel} / ${commitShort}`;
}

function ProjectSwitcher({
  projects,
  selectedId,
  onSelect,
}: {
  projects: Project[];
  selectedId: string | null;
  onSelect: (p: Project) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    if (open) document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  return (
    <div className="relative shrink-0" ref={rootRef}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex h-8 w-8 items-center justify-center rounded-lg border border-border/60 bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label="Switch project"
      >
        <ChevronsUpDown className="h-4 w-4" strokeWidth={2} aria-hidden />
      </button>
      {open ? (
        <ul
          className="absolute left-0 top-full z-[200] mt-1 max-h-64 min-w-[13rem] overflow-y-auto rounded-xl border border-border bg-card py-1 shadow-lg"
          role="listbox"
        >
          {projects.map((p) => {
            const active = p.id === selectedId;
            return (
              <li key={p.id} role="option" aria-selected={active}>
                <button
                  type="button"
                  onClick={() => {
                    onSelect(p);
                    setOpen(false);
                  }}
                  className={`w-full px-3 py-2 text-left text-sm transition-colors ${active ? "bg-primary/15 text-primary font-medium dark:bg-muted dark:text-foreground" : "hover:bg-muted"}`}
                >
                  {formatProjectTitle(p.name)}
                  <span className="block truncate text-xs text-muted-foreground font-normal">
                    {p.repo_full_name}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

function AuthGate() {
  return (
    <>
      <SignedOut>
        <div className="flex min-h-screen items-center justify-center bg-background px-4 py-10">
          <SignIn routing="hash" />
        </div>
      </SignedOut>
      <SignedIn>
        <AppShell />
      </SignedIn>
    </>
  );
}

function AppShell() {
  const { getToken, isLoaded, userId, sessionId } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const segments = location.pathname.split("/").filter(Boolean);
  const projectSlug =
    segments[0] && segments[0] !== "new" ? segments[0] : undefined;
  const analysisToken = segments[1];

  const [projects, setProjects] = useState<Project[]>([]);
  const [search, setSearch] = useState("");
  const [loadingProjects, setLoadingProjects] = useState(true);

  const [selectedProject, setSelectedProject] = useState<Project | null>(null);
  const [analyses, setAnalyses] = useState<AnalysisItem[]>([]);
  const [analysesLoading, setAnalysesLoading] = useState(false);
  const [selectedAnalysis, setSelectedAnalysis] = useState<any | null>(null);
  const [selectedAnalysisId, setSelectedAnalysisId] = useState<string | null>(
    null,
  );
  const [loadingAnalysis, setLoadingAnalysis] = useState(false);
  const [streamingAnalysisId, setStreamingAnalysisId] = useState<string | null>(
    null,
  );
  const [recentAnalysesOpen, setRecentAnalysesOpen] = useState(true);
  const [searchAnalysisOpen, setSearchAnalysisOpen] = useState(false);
  const [analysisSearchQuery, setAnalysisSearchQuery] = useState("");

  const initialProjectsFetchDone = useRef(false);
  const analysesCacheRef = useRef<
    Map<string, { items: AnalysisItem[]; at: number }>
  >(new Map());
  const analysisDetailsCacheRef = useRef<Map<string, any>>(new Map());

  async function refreshProjects() {
    const showListSpinner = !initialProjectsFetchDone.current;
    if (showListSpinner) setLoadingProjects(true);
    try {
      const token = (await getToken({ skipCache: true })) ?? (await getToken());
      if (!token) return;
      const items = await listProjects(token);
      setProjects(items);
      initialProjectsFetchDone.current = true;
    } finally {
      if (showListSpinner) setLoadingProjects(false);
    }
  }

  useEffect(() => {
    if (!isLoaded || !userId || !sessionId) return;
    refreshProjects().catch(() => setProjects([]));
  }, [isLoaded, userId, sessionId]);

  useEffect(() => {
    if (!projectSlug || !projects.length) {
      setSelectedProject(null);
      return;
    }
    const found = projects.find((p) => slugify(p.name) === projectSlug) || null;
    setSelectedProject(found);
  }, [projectSlug, projects]);

  useEffect(() => {
    if (!isLoaded || !userId || !sessionId || !selectedProject) {
      if (!selectedProject) {
        setAnalyses([]);
        setAnalysesLoading(false);
      }
      return;
    }
    const pid = selectedProject.id;
    const now = Date.now();
    const cached = analysesCacheRef.current.get(pid);
    if (cached && now - cached.at < ANALYSES_CACHE_TTL_MS) {
      setAnalyses(cached.items);
      setAnalysesLoading(false);
      return;
    }
    if (cached?.items) setAnalyses(cached.items);
    else setAnalyses([]);
    setAnalysesLoading(true);

    let cancelled = false;
    (async () => {
      try {
        const token =
          (await getToken({ skipCache: true })) ?? (await getToken());
        if (!token) return;
        const items = await listAnalyses(token, pid);
        if (cancelled) return;
        setAnalyses(items);
        analysesCacheRef.current.set(pid, { items, at: Date.now() });
      } catch {
        if (!cancelled) setAnalyses([]);
      } finally {
        if (!cancelled) setAnalysesLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isLoaded, userId, sessionId, selectedProject?.id, getToken]);

  /** Bare `/:projectSlug` → open latest analysis when the list is non-empty. */
  useEffect(() => {
    if (!isLoaded || !userId || !sessionId || !selectedProject) return;
    if (analysesLoading) return;
    const segs = location.pathname.split("/").filter(Boolean);
    if (segs.length !== 1) return;
    if (slugify(selectedProject.name) !== segs[0]) return;
    if (!analyses.length) return;
    const latest = analyses[0];
    navigate(`/${segs[0]}/${analysisRouteToken(latest)}`, { replace: true });
  }, [
    isLoaded,
    userId,
    sessionId,
    selectedProject,
    analyses,
    analysesLoading,
    location.pathname,
    navigate,
  ]);

  useEffect(() => {
    async function loadSelectedAnalysis() {
      if (
        !isLoaded ||
        !userId ||
        !sessionId ||
        !selectedProject ||
        !analysisToken
      ) {
        setSelectedAnalysis(null);
        setSelectedAnalysisId(null);
        setLoadingAnalysis(false);
        return;
      }
      if (analysisToken === "generating") {
        setSelectedAnalysis(null);
        setSelectedAnalysisId(null);
        setLoadingAnalysis(false);
        return;
      }
      const suffix = analysisIdFromToken(analysisToken);
      const found = analyses.find((item) => item.id.endsWith(suffix));
      if (!found) {
        setSelectedAnalysis(null);
        setSelectedAnalysisId(null);
        setLoadingAnalysis(false);
        return;
      }
      if (
        selectedAnalysisId === found.id &&
        selectedAnalysis?.id === found.id
      ) {
        setLoadingAnalysis(false);
        return;
      }
      const detailCacheKey = `${selectedProject.id}:${found.id}`;
      const cachedDetails = analysisDetailsCacheRef.current.get(detailCacheKey);
      if (cachedDetails) {
        setSelectedAnalysis(cachedDetails);
        setSelectedAnalysisId(found.id);
        setLoadingAnalysis(false);
        return;
      }
      setLoadingAnalysis(true);
      try {
        const token =
          (await getToken({ skipCache: true })) ?? (await getToken());
        if (!token) return;
        const data = await getAnalysisById(token, selectedProject.id, found.id);
        analysisDetailsCacheRef.current.set(detailCacheKey, data);
        setSelectedAnalysis(data);
        setSelectedAnalysisId(found.id);
      } finally {
        setLoadingAnalysis(false);
      }
    }
    loadSelectedAnalysis().catch(() => {
      setSelectedAnalysis(null);
      setLoadingAnalysis(false);
    });
  }, [
    isLoaded,
    userId,
    sessionId,
    analysisToken,
    analyses,
    selectedProject,
    selectedAnalysisId,
    selectedAnalysis?.id,
  ]);

  const filteredProjects = useMemo(
    () =>
      projects.filter((p) =>
        p.name.toLowerCase().includes(search.toLowerCase()),
      ),
    [projects, search],
  );

  const isProjectRoute = Boolean(projectSlug);

  const filteredAnalysesForSearch = useMemo(() => {
    const q = analysisSearchQuery.trim().toLowerCase();
    if (!q) return analyses;
    return analyses.filter((a) => {
      const msg = (a.commit_message || "").toLowerCase();
      const sha = a.commit_sha.toLowerCase();
      const date = new Date(a.created_at).toLocaleDateString().toLowerCase();
      return (
        msg.includes(q) ||
        sha.includes(q) ||
        a.id.toLowerCase().includes(q) ||
        date.includes(q)
      );
    });
  }, [analyses, analysisSearchQuery]);

  useEffect(() => {
    if (!searchAnalysisOpen) setAnalysisSearchQuery("");
  }, [searchAnalysisOpen]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setSearchAnalysisOpen(false);
    }
    if (searchAnalysisOpen) document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [searchAnalysisOpen]);

  function openAnalysisFromSidebar(item: AnalysisItem) {
    if (!selectedProject) return;
    navigate(`/${slugify(selectedProject.name)}/${analysisRouteToken(item)}`);
    setSearchAnalysisOpen(false);
  }

  const activeAnalysisSuffix =
    analysisToken === "generating" && streamingAnalysisId
      ? streamingAnalysisId.slice(-6)
      : analysisToken && analysisToken !== "generating"
        ? analysisIdFromToken(analysisToken)
        : null;

  return (
    <div className="h-screen bg-background text-foreground flex">
      {isProjectRoute ? (
        <aside className="my-3 ml-4 mr-0 flex w-[260px] shrink-0 flex-col self-stretch rounded-l-2xl border-r border-border/60 bg-message/88 px-3 py-3 min-h-0">
          <button
            type="button"
            onClick={() => navigate("/")}
            className="mb-2 grid w-full grid-cols-[2rem_1fr] items-center gap-x-2.5 rounded-lg py-2 px-0 text-left text-foreground transition-colors hover:bg-muted/60"
            aria-label="All projects"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-muted/60">
              <Sparkles className="h-4 w-4" aria-hidden />
            </div>
            <span className="min-w-0 truncate text-sm font-semibold tracking-tight">
              QA Assistant
            </span>
          </button>

          <nav
            className="mb-3 flex min-h-0 flex-1 flex-col space-y-0.5"
            aria-label="Project and analyses"
          >
            <div className="grid w-full grid-cols-[2rem_1fr] items-start gap-x-2.5 rounded-lg py-2 px-0 text-left">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center">
                <FolderGit2
                  className="h-4 w-4 text-muted-foreground"
                  aria-hidden
                />
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold tracking-tight">
                  {formatProjectTitle(
                    selectedProject?.name ??
                      titleFromUrlSlug(projectSlug ?? ""),
                  )}
                </p>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {selectedProject?.repo_full_name ?? "…"}
                </p>
                {selectedProject ? (
                  <p className="mt-1 truncate text-[11px] text-muted-foreground">
                    Branch: {selectedProject.branch}
                  </p>
                ) : null}
              </div>
            </div>
            <button
              type="button"
              onClick={() => navigate("/new")}
              className="grid w-full grid-cols-[2rem_1fr] items-center gap-x-2.5 rounded-lg py-2 px-0 text-left text-sm font-medium text-foreground transition-colors hover:bg-muted/60"
            >
              <span className="flex h-8 w-8 items-center justify-center">
                <SquarePen
                  className="h-4 w-4 text-muted-foreground"
                  aria-hidden
                />
              </span>
              <span className="min-w-0 truncate">New project</span>
            </button>
            <button
              type="button"
              onClick={() => setSearchAnalysisOpen(true)}
              disabled={!selectedProject}
              className="grid w-full grid-cols-[2rem_1fr] items-center gap-x-2.5 rounded-lg py-2 px-0 text-left text-sm font-medium text-foreground transition-colors hover:bg-muted/60 disabled:opacity-50"
            >
              <span className="flex h-8 w-8 items-center justify-center">
                <Search
                  className="h-4 w-4 text-muted-foreground"
                  aria-hidden
                />
              </span>
              <span className="min-w-0 truncate">Search analysis</span>
            </button>

            <div className="flex min-h-0 flex-1 flex-col border-t border-border/40 pt-2 mt-1">
            <div className="mb-2 grid w-full grid-cols-[2rem_1fr_2rem] items-center gap-x-2.5">
              <button
                type="button"
                onClick={() => setRecentAnalysesOpen((o) => !o)}
                className="col-span-2 grid grid-cols-subgrid items-center rounded-lg py-2 px-0 text-left transition-colors hover:bg-muted/50"
                aria-expanded={recentAnalysesOpen}
              >
                <span className="flex h-8 w-8 items-center justify-center">
                  {recentAnalysesOpen ? (
                    <ChevronUp
                      className="h-4 w-4 text-muted-foreground"
                      aria-hidden
                    />
                  ) : (
                    <ChevronDown
                      className="h-4 w-4 text-muted-foreground"
                      aria-hidden
                    />
                  )}
                </span>
                <span className="min-w-0 truncate text-sm font-semibold tracking-tight">
                  Recent analyses
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!selectedProject) return;
                  void navigate(`/${slugify(selectedProject.name)}/generating`);
                }}
                disabled={
                  !selectedProject || location.pathname.endsWith("/generating")
                }
                className="flex h-8 w-8 items-center justify-center justify-self-end rounded-lg bg-transparent px-0 text-foreground transition-colors hover:bg-muted disabled:opacity-50"
                aria-label="New analysis"
                title="New analysis"
              >
                <Plus className="h-4 w-4" aria-hidden />
              </button>
            </div>

            {recentAnalysesOpen ? (
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-transparent p-0">
                <div className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-0.5">
                  {!analyses.length && selectedProject && (
                    <p className="px-0 py-2 text-sm leading-snug text-muted-foreground">
                      No analyses yet. Use + to generate a plan.
                    </p>
                  )}
                  {analyses.map((item) => {
                    const { primary, secondary } = analysisListLabel(item);
                    const isActive =
                      (activeAnalysisSuffix &&
                        item.id.endsWith(activeAnalysisSuffix)) ||
                      (streamingAnalysisId && item.id === streamingAnalysisId);
                    return (
                      <button
                        type="button"
                        key={item.id}
                        onClick={() => openAnalysisFromSidebar(item)}
                        className={`w-full rounded-lg py-2 px-1 text-left text-sm transition-colors ${isActive ? "bg-muted text-foreground" : "hover:bg-muted"}`}
                      >
                        <div className="min-w-0">
                          <p className="line-clamp-2 font-semibold leading-snug">
                            {primary}
                          </p>
                          {secondary ? (
                            <p className="mt-0.5 font-mono text-xs text-muted-foreground">
                              {secondary}
                            </p>
                          ) : null}
                          <p className="mt-1 inline-flex items-center gap-1 text-xs text-muted-foreground">
                            <CalendarDays className="h-3.5 w-3.5 shrink-0" />
                            {new Date(item.created_at).toLocaleDateString()}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
            </div>
          </nav>
        </aside>
      ) : null}

      {searchAnalysisOpen ? (
        <div
          className="fixed inset-0 z-[300] flex items-start justify-center bg-black/45 px-4 pt-20 pb-8"
          role="dialog"
          aria-modal="true"
          aria-labelledby="search-analysis-title"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setSearchAnalysisOpen(false);
          }}
        >
          <div
            className="relative w-full max-w-md"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <Card className="overflow-hidden border-0 p-0 shadow-none">
              <div className="flex items-start justify-between gap-2 px-4 py-3">
                <div className="min-w-0">
                  <h2
                    id="search-analysis-title"
                    className="font-semibold text-sm"
                  >
                    Search analysis
                  </h2>
                  <p className="text-xs text-muted-foreground truncate mt-0.5">
                    {selectedProject
                      ? formatProjectTitle(selectedProject.name)
                      : titleFromUrlSlug(projectSlug || "")}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSearchAnalysisOpen(false)}
                  className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                  aria-label="Close"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="p-4 space-y-3">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <input
                    autoFocus
                    className="w-full rounded-xl border border-border/60 bg-muted/40 py-2.5 pl-9 pr-3 text-sm outline-none focus:ring-2 focus:ring-primary/30"
                    placeholder="Filter by message, hash, or date…"
                    value={analysisSearchQuery}
                    onChange={(e) => setAnalysisSearchQuery(e.target.value)}
                  />
                </div>
                <ul className="max-h-64 space-y-1 overflow-y-auto">
                  {filteredAnalysesForSearch.length === 0 ? (
                    <li className="text-sm text-muted-foreground py-4 text-center">
                      No matching analyses.
                    </li>
                  ) : (
                    filteredAnalysesForSearch.map((item) => {
                      const { primary, secondary } = analysisListLabel(item);
                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            onClick={() => openAnalysisFromSidebar(item)}
                            className="w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-muted/80 transition-colors"
                          >
                            <span className="line-clamp-2 font-medium">
                              {primary}
                            </span>
                            {secondary ? (
                              <span className="mt-0.5 block font-mono text-xs text-muted-foreground">
                                {secondary}
                              </span>
                            ) : null}
                          </button>
                        </li>
                      );
                    })
                  )}
                </ul>
              </div>
            </Card>
          </div>
        </div>
      ) : null}

      <div
        className={`flex-1 overflow-hidden bg-background flex flex-col ${isProjectRoute ? "m-3 ml-0 rounded-2xl rounded-l-none" : "m-3 rounded-2xl"}`}
      >
        <header className="flex h-14 items-center justify-between bg-background px-4">
          <div className="flex min-w-0 flex-1 items-center gap-3 pr-3">
            {!isProjectRoute ? (
              <button
                type="button"
                onClick={() => navigate("/")}
                className="flex shrink-0 items-center gap-2.5 rounded-lg px-1 py-1 text-left text-foreground transition-colors hover:bg-muted/60"
                aria-label="All projects"
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-muted/60">
                  <Sparkles className="h-4 w-4" aria-hidden />
                </div>
                <span className="truncate text-sm font-semibold tracking-tight">
                  QA Assistant
                </span>
              </button>
            ) : null}
            {projectSlug && projects.length > 0 ? (
              <ProjectSwitcher
                projects={projects}
                selectedId={selectedProject?.id ?? null}
                onSelect={(p) => navigate(`/${slugify(p.name)}`)}
              />
            ) : null}
            {segments.length > 0 ? (
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground/90 tracking-tight">
                {headerBreadcrumbText(
                  segments,
                  projectSlug,
                  analysisToken,
                  selectedProject,
                  selectedAnalysis,
                )}
              </span>
            ) : null}
          </div>
          <div className="flex gap-2 items-center">
            <ThemeToggle />
            <UserButton />
          </div>
        </header>
        <main className="flex-1 min-h-0 overflow-hidden flex flex-col p-5">
          <Routes>
            <Route
              path="/"
              element={
                <ProjectsHome
                  displayProjects={filteredProjects}
                  totalProjectCount={projects.length}
                  loading={loadingProjects}
                  search={search}
                  onSearchChange={setSearch}
                  onCreate={() => navigate("/new")}
                  onOpen={(p) => navigate(`/${slugify(p.name)}`)}
                />
              }
            />
            <Route
              path="/new"
              element={
                <CreateProjectPage
                  onBack={() => navigate("/")}
                  onCreated={(created) => {
                    const row: Project = {
                      id: created.id,
                      name: created.name,
                      repo_full_name: created.repo_full_name,
                      branch: created.branch,
                    };
                    setProjects((prev) =>
                      prev.some((p) => p.id === row.id) ? prev : [row, ...prev],
                    );
                    navigate(`/${slugify(row.name)}`);
                    void refreshProjects();
                  }}
                />
              }
            />
            <Route
              path="/:projectSlug"
              element={
                <ProjectPage
                  project={selectedProject}
                  loadingProjects={loadingProjects}
                  hasAnalyses={analyses.length > 0}
                  analysesLoading={analysesLoading}
                  onStartNewAnalysis={() => {
                    if (!selectedProject) return;
                    void navigate(
                      `/${slugify(selectedProject.name)}/generating`,
                    );
                  }}
                />
              }
            />
            <Route
              path="/:projectSlug/generating"
              element={
                <GeneratingAnalysisPage
                  project={selectedProject}
                  setAnalyses={setAnalyses}
                  analysesCacheRef={analysesCacheRef}
                  setStreamingAnalysisId={setStreamingAnalysisId}
                />
              }
            />
            <Route
              path="/:projectSlug/:analysisToken"
              element={
                <ProjectAnalysisPage
                  project={selectedProject}
                  analysis={selectedAnalysis}
                  analysisId={selectedAnalysisId}
                  loading={loadingAnalysis}
                  loadingProjects={loadingProjects}
                />
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      </div>
    </div>
  );
}

function ProjectsHome({
  displayProjects,
  totalProjectCount,
  loading,
  search,
  onSearchChange,
  onCreate,
  onOpen,
}: {
  displayProjects: Project[];
  totalProjectCount: number;
  loading: boolean;
  search: string;
  onSearchChange: (value: string) => void;
  onCreate: () => void;
  onOpen: (project: Project) => void;
}) {
  if (loading) return <LoadingBlock label="Loading projects…" />;
  if (totalProjectCount === 0) {
    return (
      <div className="flex flex-1 min-h-0 flex-col gap-4">
        <div className="flex shrink-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            {/* <h1 className="text-xl font-semibold tracking-tight">Projects</h1> */}
            {/* <p className="text-sm text-muted-foreground">
              Search and open a repository-backed project.
            </p> */}
          </div>
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              className="w-full rounded-xl border border-border/60 bg-muted/40 py-2.5 pl-9 pr-3 text-sm outline-none focus:ring-2 focus:ring-primary/30"
              placeholder="Search projects…"
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              aria-label="Search projects"
            />
          </div>
        </div>
        <div className="flex flex-1 min-h-0 items-center justify-center">
          <Card className="w-full max-w-md space-y-3 text-center">
            <h2 className="font-semibold text-lg">No projects yet</h2>
            <p className="text-sm text-muted-foreground">
              Create a project to connect a repo and branch for manual test
              plans.
            </p>
            <Button onClick={onCreate} className="mx-auto">
              <span className="inline-flex items-center gap-2">
                <Plus className="h-4 w-4" />
                New project
              </span>
            </Button>
          </Card>
        </div>
      </div>
    );
  }
  if (totalProjectCount > 0 && displayProjects.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-5">
        <div className="flex shrink-0 flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Projects</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Open a project to view analyses and plans.
            </p>
          </div>
          <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center lg:w-auto">
            <div className="relative min-w-0 flex-1 lg:w-72">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                className="w-full rounded-xl border border-border/60 bg-muted/40 py-2.5 pl-9 pr-3 text-sm outline-none focus:ring-2 focus:ring-primary/30"
                placeholder="Search projects…"
                value={search}
                onChange={(e) => onSearchChange(e.target.value)}
                aria-label="Search projects"
              />
            </div>
            <Button onClick={onCreate} className="mx-auto">
              <span className="inline-flex items-center gap-2">
                <Plus className="h-4 w-4" />
                New project
              </span>
            </Button>
            {/* <Button
              type="button"
              onClick={onCreate}
              className="shrink-0 whitespace-nowrap"
            >
              <span className="inline-flex items-center gap-2">
                <Plus className="h-4 w-4" />
                New project
              </span>
            </Button> */}
          </div>
        </div>
        <Card className="border-dashed py-10 text-center">
          <p className="text-sm text-muted-foreground">
            No projects match your search.
          </p>
          <button
            type="button"
            className="mt-3 text-sm font-medium text-primary hover:underline"
            onClick={() => onSearchChange("")}
          >
            Clear search
          </button>
        </Card>
      </div>
    );
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5">
      <div className="flex shrink-0 flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Projects</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Open a project to view analyses and plans.
          </p>
        </div>
        <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center lg:w-auto">
          <div className="relative min-w-0 flex-1 lg:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              className="w-full rounded-xl border border-border/60 bg-muted/40 py-2.5 pl-9 pr-3 text-sm outline-none focus:ring-2 focus:ring-primary/30"
              placeholder="Search projects…"
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              aria-label="Search projects"
            />
          </div>
          <Button
            type="button"
            onClick={onCreate}
            className="shrink-0 whitespace-nowrap"
          >
            <span className="inline-flex items-center gap-2">
              <Plus className="h-4 w-4" />
              New project
            </span>
          </Button>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pr-1">
        <div className="grid grid-cols-1 gap-4 pb-2 md:grid-cols-2 xl:grid-cols-3">
          {displayProjects.map((project) => (
            <button
              key={project.id}
              type="button"
              className="text-left"
              onClick={() => onOpen(project)}
            >
              <Card className="cursor-pointer space-y-2 border border-border/50 transition-colors hover:bg-muted/30">
                <p className="font-semibold">{project.name}</p>
                <p className="text-xs text-muted-foreground">
                  {project.repo_full_name}
                </p>
                <p className="text-xs text-muted-foreground">
                  Branch: {project.branch}
                </p>
              </Card>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function CreateProjectPage({
  onBack,
  onCreated,
}: {
  onBack: () => void;
  onCreated: (project: {
    id: string;
    name: string;
    repo_full_name: string;
    branch: string;
  }) => void;
}) {
  const { getToken, isLoaded, userId, sessionId } = useAuth();
  const [name, setName] = useState("");
  const [repos, setRepos] = useState<Array<{ full_name: string }>>([]);
  const [branches, setBranches] = useState<Array<{ name: string }>>([]);
  const [repo, setRepo] = useState("");
  const [branch, setBranch] = useState("");
  const [connected, setConnected] = useState(true);
  const [creating, setCreating] = useState(false);
  const [connectingGithub, setConnectingGithub] = useState(false);

  useEffect(() => {
    if (!isLoaded || !userId || !sessionId) return;
    getToken({ skipCache: true })
      .then((t) => t ?? getToken())
      .then(async (token) => {
        if (!token) return;
        try {
          const items = await listRepos(token);
          setRepos(items);
          setConnected(true);
        } catch {
          setConnected(false);
        }
      });
  }, [isLoaded, userId, sessionId, getToken]);

  useEffect(() => {
    if (!isLoaded || !userId || !sessionId || !repo) return;
    getToken({ skipCache: true })
      .then((t) => t ?? getToken())
      .then(async (token) => {
        if (!token) return;
        const items = await listBranches(token, repo);
        setBranches(items);
      });
  }, [isLoaded, userId, sessionId, getToken, repo]);

  async function connectGithub() {
    const token = (await getToken({ skipCache: true })) ?? (await getToken());
    if (!token) return;
    setConnectingGithub(true);
    try {
      const data = await getGithubOAuthUrl(token);
      window.location.href = data.url;
    } catch (error) {
      console.error(error);
    } finally {
      setConnectingGithub(false);
    }
  }

  async function submit() {
    const token = (await getToken({ skipCache: true })) ?? (await getToken());
    if (!token || !name || !repo || !branch || creating) return;
    setCreating(true);
    try {
      const created = await createProject(token, {
        name,
        repo_full_name: repo,
        branch,
      });
      onCreated(created);
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="flex-1 min-h-0 overflow-y-auto">
      <div className="mx-auto max-w-2xl">
        <button
          type="button"
          onClick={onBack}
          className="mb-4 inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border/60 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          aria-label="Back to projects"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden />
        </button>
        <Card className="space-y-4">
          <h1 className="text-xl font-semibold">Create Project</h1>
          <input
            className="w-full rounded-xl bg-muted px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary/30"
            placeholder="Project name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          {!connected ? (
            <Card className="space-y-2">
              <p className="text-sm">GitHub is not connected.</p>
              <Button
                variant="outline"
                disabled={connectingGithub}
                onClick={() => void connectGithub()}
              >
                <span className="inline-flex items-center gap-2">
                  {connectingGithub ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <Github size={16} />
                  )}
                  {connectingGithub ? "Connecting…" : "Connect GitHub"}
                </span>
              </Button>
            </Card>
          ) : (
            <>
              <select
                className="w-full rounded-xl bg-muted px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary/30"
                value={repo}
                onChange={(e) => setRepo(e.target.value)}
              >
                <option value="">Select repository</option>
                {repos.map((item) => (
                  <option key={item.full_name} value={item.full_name}>
                    {item.full_name}
                  </option>
                ))}
              </select>
              <select
                className="w-full rounded-xl bg-muted px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary/30"
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
              >
                <option value="">Select branch</option>
                {branches.map((item) => (
                  <option key={item.name} value={item.name}>
                    {item.name}
                  </option>
                ))}
              </select>
            </>
          )}
          <Button
            disabled={!connected || !name || !repo || !branch || creating}
            onClick={() => void submit()}
          >
            {creating ? (
              <span className="inline-flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" />
                Creating…
              </span>
            ) : (
              "Create Project"
            )}
          </Button>
        </Card>
      </div>
    </div>
  );
}

function GeneratingAnalysisPage({
  project,
  setAnalyses,
  analysesCacheRef,
  setStreamingAnalysisId,
}: {
  project: Project | null;
  setAnalyses: Dispatch<SetStateAction<AnalysisItem[]>>;
  analysesCacheRef: MutableRefObject<
    Map<string, { items: AnalysisItem[]; at: number }>
  >;
  setStreamingAnalysisId: Dispatch<SetStateAction<string | null>>;
}) {
  const { getToken } = useAuth();
  const navigate = useNavigate();
  const [status, setStatus] = useState("Preparing…");
  const [buffer, setBuffer] = useState("");
  const pendingIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!project) return;
    const ac = new AbortController();
    pendingIdRef.current = null;
    setBuffer("");
    setStatus("Preparing…");

    (async () => {
      try {
        const token =
          (await getToken({ skipCache: true })) ?? (await getToken());
        if (!token) return;
        await streamAnalyzeProject(
          token,
          project.id,
          {
            onStatus: (_phase, message) => setStatus(message),
            onStarted: ({ analysis_id, commit_sha, commit_message }) => {
              pendingIdRef.current = analysis_id;
              setStreamingAnalysisId(analysis_id);
              setAnalyses((prev) => {
                const row: AnalysisItem = {
                  id: analysis_id,
                  commit_sha,
                  commit_message,
                  created_at: new Date().toISOString(),
                  generation_status: "streaming",
                };
                const next = [row, ...prev.filter((a) => a.id !== analysis_id)];
                analysesCacheRef.current.set(project.id, {
                  items: next,
                  at: Date.now(),
                });
                return next;
              });
            },
            onDelta: (text) => setBuffer((b) => b + text),
            onComplete: (a) => {
              setStreamingAnalysisId(null);
              const item: AnalysisItem = {
                id: String(a.id),
                commit_sha: String(a.commit_sha),
                commit_message: String(a.commit_message ?? ""),
                created_at: String(a.created_at),
              };
              setAnalyses((prev) => {
                const next = [item, ...prev.filter((x) => x.id !== item.id)];
                analysesCacheRef.current.set(project.id, {
                  items: next,
                  at: Date.now(),
                });
                return next;
              });
              navigate(`/${slugify(project.name)}/${analysisRouteToken(item)}`);
            },
            onExisting: (a) => {
              setStreamingAnalysisId(null);
              const item: AnalysisItem = {
                id: String(a.id),
                commit_sha: String(a.commit_sha),
                commit_message: String(a.commit_message ?? ""),
                created_at: String(a.created_at),
              };
              navigate(`/${slugify(project.name)}/${analysisRouteToken(item)}`);
            },
            onError: (msg) => {
              setStreamingAnalysisId(null);
              const pid = pendingIdRef.current;
              if (pid) {
                setAnalyses((prev) => {
                  const next = prev.filter((x) => x.id !== pid);
                  analysesCacheRef.current.set(project.id, {
                    items: next,
                    at: Date.now(),
                  });
                  return next;
                });
              }
              setStatus(msg || "Something went wrong");
              navigate(`/${slugify(project.name)}`);
            },
          },
          ac.signal,
        );
      } catch {
        if (ac.signal.aborted) return;
        setStreamingAnalysisId(null);
        const pid = pendingIdRef.current;
        if (pid && project) {
          setAnalyses((prev) => {
            const next = prev.filter((x) => x.id !== pid);
            analysesCacheRef.current.set(project.id, {
              items: next,
              at: Date.now(),
            });
            return next;
          });
        }
        navigate(`/${slugify(project.name)}`);
      }
    })();

    return () => {
      ac.abort();
      setStreamingAnalysisId(null);
    };
  }, [
    project?.id,
    getToken,
    navigate,
    setAnalyses,
    analysesCacheRef,
    setStreamingAnalysisId,
  ]);

  if (!project) {
    return (
      <p className="text-sm text-muted-foreground">
        Open this page from a project to generate a new analysis.
      </p>
    );
  }

  return (
    <div className="flex flex-1 min-h-0 flex-col gap-4">
      <Card className="shrink-0 space-y-2 p-4">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin shrink-0 text-primary" />
          <span>{status}</span>
        </div>
      </Card>
      <Card className="min-h-0 flex-1 overflow-hidden flex flex-col p-0">
        <div className="shrink-0 border-b border-border/60 px-4 py-2">
          <h3 className="text-sm font-semibold">Live generation</h3>
        </div>
        <pre className="min-h-[120px] flex-1 overflow-auto p-4 text-[11px] leading-relaxed font-mono whitespace-pre-wrap break-words text-muted-foreground">
          {buffer || "…"}
        </pre>
      </Card>
      <Card className="shrink-0 overflow-hidden p-0 opacity-90">
        <div className="border-b border-border/60 px-4 py-2">
          <h3 className="text-sm font-semibold">Follow-up chat</h3>
        </div>
        <div className="px-4 py-3 text-sm text-muted-foreground">
          Chat unlocks when the plan is ready. You will be moved to the analysis
          automatically.
        </div>
        <div className="border-t border-border/60 px-4 py-3">
          <input
            disabled
            className="w-full rounded-xl bg-muted/50 px-3 py-2.5 text-sm opacity-60"
            placeholder="Ask about this plan after generation completes…"
          />
        </div>
      </Card>
    </div>
  );
}

function ProjectPage({
  project,
  loadingProjects,
  hasAnalyses,
  analysesLoading,
  onStartNewAnalysis,
}: {
  project: Project | null;
  loadingProjects: boolean;
  hasAnalyses: boolean;
  analysesLoading: boolean;
  onStartNewAnalysis: () => void;
}) {
  if (!project) {
    if (loadingProjects) {
      return <LoadingBlock label="Loading project…" />;
    }
    return <p className="text-sm text-muted-foreground">Project not found.</p>;
  }
  if (analysesLoading) {
    return <LoadingBlock label="Loading analyses…" />;
  }
  if (hasAnalyses) {
    return <LoadingBlock label="Opening latest plan…" />;
  }
  return (
    <div className="flex flex-1 min-h-0 flex-col items-center justify-center gap-4 p-6">
      <Button
        type="button"
        onClick={onStartNewAnalysis}
        className="min-w-[200px]"
      >
        <span className="inline-flex items-center gap-2">
          <Plus className="h-4 w-4" aria-hidden />
          New test analysis
        </span>
      </Button>
    </div>
  );
}

function ProjectAnalysisPage({
  project,
  analysis,
  analysisId,
  loading,
  loadingProjects,
}: {
  project: Project | null;
  analysis: any | null;
  analysisId: string | null;
  loading: boolean;
  loadingProjects: boolean;
}) {
  const { getToken } = useAuth();
  const [followUp, setFollowUp] = useState("");
  const [sending, setSending] = useState(false);
  const [streamReply, setStreamReply] = useState("");
  const [, bumpChat] = useReducer((x: number) => x + 1, 0);
  const [chatCollapsed, setChatCollapsed] = useState(false);
  const projectId = project?.id;
  if (!project) {
    if (loadingProjects) {
      return <LoadingBlock label="Loading project…" />;
    }
    return <p className="text-sm text-muted-foreground">Project not found.</p>;
  }
  if (loading) return <LoadingBlock label="Loading analysis…" />;
  if (!analysis)
    return <p className="text-sm text-muted-foreground">Analysis not found.</p>;
  if (analysis.generation_status === "streaming") {
    return <LoadingBlock label="Plan is still generating…" />;
  }

  async function sendMessage() {
    if (!analysisId || !projectId || !followUp.trim()) return;
    setSending(true);
    setStreamReply("");
    const text = followUp.trim();
    setFollowUp("");
    try {
      const token = (await getToken({ skipCache: true })) ?? (await getToken());
      if (!token) return;
      await streamAnalysisFollowUp(token, projectId, analysisId, text, {
        onUser: (um) => {
          analysis.chat_messages = [...(analysis.chat_messages || []), um];
          bumpChat();
        },
        onDelta: (t) => setStreamReply((s) => s + t),
        onComplete: (am) => {
          analysis.chat_messages = [...(analysis.chat_messages || []), am];
          setStreamReply("");
          bumpChat();
        },
        onError: () => {
          setStreamReply("");
          bumpChat();
        },
      });
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 bg-transparent">
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-transparent pr-1">
        <AnalysisView analysis={analysis} />
      </div>
      {chatCollapsed ? (
        <button
          type="button"
          onClick={() => setChatCollapsed(false)}
          className="shrink-0 flex w-full items-center justify-between gap-3 rounded-2xl bg-card px-4 py-3 text-left transition hover:bg-muted z-50"
        >
          <div className="min-w-0">
            <p className="text-sm font-semibold">Follow-up chat</p>
            <p className="text-xs text-muted-foreground truncate">
              {(analysis.chat_messages || []).length
                ? `${(analysis.chat_messages || []).length} messages — click to expand`
                : "Expand to ask questions about this plan"}
            </p>
          </div>
          <ChevronUp
            className="h-5 w-5 shrink-0 text-muted-foreground"
            aria-hidden
          />
        </button>
      ) : (
        <Card className="shrink-0 z-50 flex flex-col overflow-hidden border-0 p-0 shadow-none bg-card transition-[box-shadow] duration-200 focus-within:z-[60] focus-within:ring-2 focus-within:ring-primary/20 focus-within:ring-offset-2 focus-within:ring-offset-card">
          <div className="shrink-0 flex items-start justify-between gap-2 px-4 pt-3 pb-2">
            <div className="min-w-0">
              <h3 className="font-semibold text-sm">Follow-up chat</h3>
              {/* <p className="text-xs text-muted-foreground mt-0.5">Replies use Markdown. Minimize to focus on the plan.</p> */}
            </div>
            <button
              type="button"
              onClick={() => setChatCollapsed(true)}
              className="shrink-0 rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
              aria-label="Minimize chat panel"
            >
              <ChevronDown className="h-5 w-5" aria-hidden />
            </button>
          </div>
          <div className="flex-1 min-h-[120px] max-h-[min(280px,28vh)] overflow-y-auto bg-background px-4 py-3 space-y-2 scroll-smooth">
            {(analysis.chat_messages || []).map((message: any, idx: number) => (
              <div
                key={idx}
                className={`flex w-full ${message.role === "user" ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={
                    message.role === "user"
                      ? "max-w-[min(100%,28rem)] rounded-xl border border-border/50 bg-muted px-3 py-2 text-sm text-foreground shadow-sm"
                      : "max-w-[min(100%,28rem)] text-[15px] leading-relaxed text-foreground/95"
                  }
                >
                  {message.role === "assistant" ? (
                    <ChatMarkdown content={message.content || ""} />
                  ) : (
                    <p className="whitespace-pre-wrap leading-relaxed text-left">
                      {message.content}
                    </p>
                  )}
                </div>
              </div>
            ))}
            {streamReply ? (
              <div className="flex w-full justify-start">
                <div className="max-w-[min(100%,28rem)] text-[15px] leading-relaxed text-foreground/95">
                  <ChatMarkdown content={streamReply} />
                </div>
              </div>
            ) : null}
            {sending && !streamReply ? (
              <div className="flex w-full justify-start">
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2
                    className="h-4 w-4 animate-spin shrink-0"
                    aria-hidden
                  />
                  Thinking…
                </div>
              </div>
            ) : null}
            {!(analysis.chat_messages || []).length &&
              !streamReply &&
              !sending && (
                <p className="text-sm text-muted-foreground">
                  Start by asking how to run a scenario, clarify risk, or walk
                  through API checks.
                </p>
              )}
          </div>
          <div className="shrink-0 relative z-[70] bg-card px-4 pt-3 pb-4">
            <div className="flex items-stretch gap-2 origin-bottom transition-transform duration-200 ease-out has-[input:focus]:scale-[1.02]">
              <input
                value={followUp}
                onChange={(e) => setFollowUp(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void sendMessage();
                  }
                }}
                placeholder="Ask more about this test plan..."
                disabled={sending}
                className="flex-1 min-w-0 rounded-xl bg-background px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary/35 disabled:opacity-60"
              />
              <Button
                type="button"
                className="shrink-0 px-3 min-w-[2.75rem] inline-flex items-center justify-center"
                onClick={() => void sendMessage()}
                disabled={sending || !followUp.trim()}
                aria-label={sending ? "Sending message" : "Send message"}
              >
                {sending ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                ) : (
                  <Send className="h-4 w-4" aria-hidden strokeWidth={2} />
                )}
              </Button>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}

export function App() {
  return (
    <Routes>
      <Route path="/*" element={<AuthGate />} />
    </Routes>
  );
}
