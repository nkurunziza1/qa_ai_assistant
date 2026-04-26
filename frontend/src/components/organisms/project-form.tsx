import { useEffect, useState } from "react";
import { useAuth } from "@clerk/clerk-react";

import { createProject, listBranches, listRepos } from "../../lib/api";
import { Button } from "../atoms/button";
import { Card } from "../atoms/card";

interface ProjectFormProps {
  onCreated: () => void;
}

export function ProjectForm({ onCreated }: ProjectFormProps) {
  const { getToken } = useAuth();
  const [name, setName] = useState("");
  const [repo, setRepo] = useState("");
  const [branch, setBranch] = useState("");
  const [repos, setRepos] = useState<Array<{ full_name: string }>>([]);
  const [branches, setBranches] = useState<Array<{ name: string }>>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getToken().then((token) => {
      if (!token) return;
      listRepos(token).then(setRepos).catch(() => setRepos([]));
    });
  }, [getToken]);

  useEffect(() => {
    if (!repo) return;
    getToken().then((token) => {
      if (!token) return;
      listBranches(token, repo).then(setBranches).catch(() => setBranches([]));
    });
  }, [getToken, repo]);

  async function submit() {
    if (!name || !repo || !branch) return;
    setBusy(true);
    try {
      const token = await getToken();
      if (!token) return;
      await createProject(token, { name, repo_full_name: repo, branch });
      setName("");
      setRepo("");
      setBranch("");
      onCreated();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="space-y-3">
      <h3 className="font-semibold text-sm">Create Project</h3>
      <input className="w-full rounded-xl px-3 py-2.5 bg-muted text-sm outline-none focus:ring-2 focus:ring-primary/30" placeholder="Project name" value={name} onChange={(e) => setName(e.target.value)} />
      <select className="w-full rounded-xl px-3 py-2.5 bg-muted text-sm outline-none focus:ring-2 focus:ring-primary/30" value={repo} onChange={(e) => setRepo(e.target.value)}>
        <option value="">Select repository</option>
        {repos.map((item) => (
          <option key={item.full_name} value={item.full_name}>
            {item.full_name}
          </option>
        ))}
      </select>
      <select className="w-full rounded-xl px-3 py-2.5 bg-muted text-sm outline-none focus:ring-2 focus:ring-primary/30" value={branch} onChange={(e) => setBranch(e.target.value)}>
        <option value="">Select branch</option>
        {branches.map((item) => (
          <option key={item.name} value={item.name}>
            {item.name}
          </option>
        ))}
      </select>
      <Button onClick={submit} disabled={busy || !name || !repo || !branch}>
        {busy ? "Creating..." : "Create project"}
      </Button>
    </Card>
  );
}
