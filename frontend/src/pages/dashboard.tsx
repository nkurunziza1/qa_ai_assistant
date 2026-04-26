import { useEffect, useState } from "react";
import {
  SignedIn,
  SignedOut,
  SignInButton,
  UserButton,
  useAuth,
} from "@clerk/clerk-react";
import {
  Sparkles,
  LayoutDashboard,
  Github,
  FolderGit2,
  FlaskConical,
} from "lucide-react";

import { getAnalysis, getGithubOAuthUrl, listProjects } from "../lib/api";
import { Button } from "../components/atoms/button";
import { Card } from "../components/atoms/card";
import { ThemeToggle } from "../components/molecules/theme-toggle";
import { AnalysisView } from "../components/organisms/analysis-view";
import { ProjectForm } from "../components/organisms/project-form";

type Project = {
  id: string;
  name: string;
  repo_full_name: string;
  branch: string;
  indexed: boolean;
};

export function DashboardPage() {
  const { getToken } = useAuth();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState("");
  const [analysis, setAnalysis] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);

  async function loadProjects() {
    const token = await getToken();
    if (!token) return;
    const data = await listProjects(token);
    setProjects(data);
  }

  useEffect(() => {
    loadProjects().catch(() => undefined);
  }, []);

  async function connectGithub() {
    const token = await getToken();
    if (!token) return;
    const data = await getGithubOAuthUrl(token);
    window.location.href = data.url;
  }

  async function runAnalysis() {
    const token = await getToken();
    if (!token || !projectId) return;
    setBusy(true);
    try {
      const result = await getAnalysis(token, projectId);
      setAnalysis(result);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="h-screen bg-background text-foreground">
      <SignedOut>
        <div className="flex h-screen items-center justify-center">
          <Card className="text-center space-y-4 w-[360px]">
            <h1 className="font-semibold text-lg">QA Assistant</h1>
            <p className="text-sm text-muted-foreground">
              Turn code changes into clear, actionable manual test plans.
            </p>
            <SignInButton>
              <Button className="w-full">Continue with Clerk</Button>
            </SignInButton>
          </Card>
        </div>
      </SignedOut>
      <SignedIn>
        <div className="flex h-full overflow-hidden">
          <aside className="hidden md:flex md:w-64 bg-card/80 p-4 m-3 rounded-2xl">
            <div className="w-full flex flex-col">
              <div className="flex items-center gap-2 mb-6">
                <div className="h-8 w-8 rounded-md bg-primary/20 dark:bg-white/10 flex items-center justify-center text-primary dark:text-foreground">
                  <Sparkles className="h-4 w-4" />
                </div>
                <div>
                  <p className="font-semibold text-sm">QA Assistant</p>
                  <p className="text-xs text-muted-foreground">Manual Testing Intelligence</p>
                </div>
              </div>

              <nav className="space-y-1">
                <button className="w-full flex items-center gap-2 px-3 py-2 rounded-lg bg-primary/20 text-primary text-sm dark:bg-white/10 dark:text-foreground">
                  <LayoutDashboard className="h-4 w-4" />
                  Dashboard
                </button>
                <button className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm text-muted-foreground">
                  <FolderGit2 className="h-4 w-4" />
                  Projects
                </button>
                <button className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm text-muted-foreground">
                  <FlaskConical className="h-4 w-4" />
                  Analyses
                </button>
              </nav>

              <div className="mt-auto">
                <Card className="space-y-2">
                  <h3 className="font-semibold text-sm">Connect Repository</h3>
                  <Button
                    onClick={connectGithub}
                    variant="outline"
                    className="w-full"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Github size={16} />
                      Connect GitHub
                    </span>
                  </Button>
                </Card>
              </div>
            </div>
          </aside>

          <div className="flex-1 flex flex-col min-w-0 overflow-hidden m-3">
            <header className="h-14 px-4 flex items-center justify-between bg-card/80 rounded-2xl shrink-0">
              <div>
                <h1 className="text-base font-semibold">Testing Command Center</h1>
                <p className="text-xs text-muted-foreground">
                  Analyze branch changes and produce high-confidence manual QA scenarios.
                </p>
              </div>
              <div className="flex gap-2 items-center">
                <ThemeToggle />
                <UserButton />
              </div>
            </header>

            <main className="flex-1 overflow-y-auto p-4 md:p-6 mt-3 bg-card/30 rounded-2xl">
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="space-y-4">
                  <Card className="space-y-2 md:hidden">
                    <h3 className="font-semibold text-sm">Connect Repository</h3>
                    <Button
                      onClick={connectGithub}
                      variant="outline"
                      className="w-full"
                    >
                      <span className="inline-flex items-center gap-2">
                        <Github size={16} />
                        Connect GitHub
                      </span>
                    </Button>
                  </Card>
                  <ProjectForm onCreated={loadProjects} />
                </div>

                <div className="lg:col-span-2 space-y-4">
                  <Card className="space-y-3">
                    <h3 className="font-semibold text-sm">Generate Manual Test Analysis</h3>
                    <select
                      className="w-full rounded-xl px-3 py-2.5 bg-muted text-sm outline-none focus:ring-2 focus:ring-primary/30"
                      value={projectId}
                      onChange={(e) => setProjectId(e.target.value)}
                    >
                      <option value="">Choose a project and branch</option>
                      {projects.map((project) => (
                        <option key={project.id} value={project.id}>
                          {project.name} - {project.repo_full_name}@{project.branch}
                        </option>
                      ))}
                    </select>
                    <Button onClick={runAnalysis} disabled={busy || !projectId}>
                      {busy ? "Generating..." : "Generate Test Plan"}
                    </Button>
                  </Card>
                  <AnalysisView analysis={analysis} />
                </div>
              </div>
            </main>
          </div>
        </div>
      </SignedIn>
    </div>
  );
}
