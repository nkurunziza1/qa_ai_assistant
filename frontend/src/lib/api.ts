const envBase = import.meta.env.VITE_API_BASE_URL?.trim();
const API_BASE_URL =
  envBase && envBase.length > 0
    ? envBase.replace(/\/$/, "")
    : "/api";

function tokenHeader(token: string) {
  return { Authorization: `Bearer ${token}` };
}

function requireSessionToken(
  token: string | null | undefined,
): asserts token is string {
  if (!token || typeof token !== "string" || !token.trim()) {
    throw new Error(
      "Session not ready or not signed in. Wait a moment and try again.",
    );
  }
}

export async function getGithubOAuthUrl(token: string) {
  requireSessionToken(token);
  const response = await fetch(`${API_BASE_URL}/github/oauth/url`, {
    headers: tokenHeader(token),
  });
  if (!response.ok) throw new Error("Failed to create GitHub OAuth URL");
  return response.json();
}

export async function listRepos(token: string) {
  requireSessionToken(token);
  const response = await fetch(`${API_BASE_URL}/github/repos`, {
    headers: tokenHeader(token),
  });
  if (!response.ok) throw new Error("Failed to list repositories");
  return response.json();
}

export async function listBranches(token: string, fullName: string) {
  requireSessionToken(token);
  const response = await fetch(
    `${API_BASE_URL}/github/repos/${fullName}/branches`,
    { headers: tokenHeader(token) },
  );
  if (!response.ok) throw new Error("Failed to list branches");
  return response.json();
}

export async function createProject(
  token: string,
  payload: { name: string; repo_full_name: string; branch: string },
) {
  requireSessionToken(token);
  const response = await fetch(`${API_BASE_URL}/projects`, {
    method: "POST",
    headers: { ...tokenHeader(token), "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error("Failed to create project");
  return response.json();
}

export async function listProjects(token: string) {
  requireSessionToken(token);
  const response = await fetch(`${API_BASE_URL}/projects`, {
    headers: tokenHeader(token),
  });
  if (!response.ok) throw new Error("Failed to list projects");
  return response.json();
}

export async function getAnalysis(token: string, projectId: string) {
  requireSessionToken(token);
  const response = await fetch(`${API_BASE_URL}/analysis/${projectId}`, {
    method: "POST",
    headers: tokenHeader(token),
  });
  if (!response.ok) throw new Error("Failed to fetch analysis");
  return response.json();
}

export async function listAnalyses(token: string, projectId: string) {
  requireSessionToken(token);
  const response = await fetch(`${API_BASE_URL}/analysis/${projectId}`, {
    headers: tokenHeader(token),
  });
  if (!response.ok) throw new Error("Failed to list analyses");
  return response.json();
}

export async function getAnalysisById(
  token: string,
  projectId: string,
  analysisId: string,
) {
  requireSessionToken(token);
  const response = await fetch(
    `${API_BASE_URL}/analysis/${projectId}/${analysisId}`,
    {
      headers: tokenHeader(token),
    },
  );
  if (!response.ok) throw new Error("Failed to load analysis");
  return response.json();
}

export async function sendAnalysisFollowUp(
  token: string,
  projectId: string,
  analysisId: string,
  message: string,
) {
  requireSessionToken(token);
  const response = await fetch(
    `${API_BASE_URL}/analysis/${projectId}/${analysisId}/follow-up`,
    {
      method: "POST",
      headers: { ...tokenHeader(token), "Content-Type": "application/json" },
      body: JSON.stringify({ message }),
    },
  );
  if (!response.ok) throw new Error("Failed to send follow-up message");
  return response.json();
}

export type StreamEvent = Record<string, unknown> & { type?: string };

async function consumeSseJsonStream(
  response: Response,
  onEvent: (data: StreamEvent) => void,
): Promise<void> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("No response body");
  const dec = new TextDecoder();
  let buf = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let sep: number;
    while ((sep = buf.indexOf("\n\n")) !== -1) {
      const block = buf.slice(0, sep);
      buf = buf.slice(sep + 2);
      for (const line of block.split("\n")) {
        if (!line.startsWith("data: ")) continue;
        const raw = line.slice(6).trim();
        if (!raw || raw === "[DONE]") continue;
        onEvent(JSON.parse(raw) as StreamEvent);
      }
    }
  }
}

export async function streamAnalyzeProject(
  token: string,
  projectId: string,
  handlers: {
    onStatus?: (phase: string, message: string) => void;
    onStarted?: (p: {
      analysis_id: string;
      commit_sha: string;
      commit_message: string;
    }) => void;
    onDelta?: (text: string) => void;
    onComplete?: (analysis: Record<string, unknown>) => void;
    onExisting?: (analysis: Record<string, unknown>) => void;
    onError?: (message: string) => void;
  },
  signal?: AbortSignal,
): Promise<void> {
  requireSessionToken(token);
  const response = await fetch(
    `${API_BASE_URL}/analysis/${projectId}/stream-generate`,
    {
      method: "POST",
      headers: tokenHeader(token),
      signal,
    },
  );
  if (!response.ok) {
    const err = await response.text().catch(() => "");
    throw new Error(err || "Failed to start analysis stream");
  }
  await consumeSseJsonStream(response, (ev) => {
    const t = ev.type;
    if (t === "status") {
      handlers.onStatus?.(String(ev.phase ?? ""), String(ev.message ?? ""));
    } else if (t === "started") {
      handlers.onStarted?.({
        analysis_id: String(ev.analysis_id),
        commit_sha: String(ev.commit_sha),
        commit_message: String(ev.commit_message ?? ""),
      });
    } else if (t === "delta") {
      handlers.onDelta?.(String(ev.text ?? ""));
    } else if (t === "complete") {
      handlers.onComplete?.(ev.analysis as Record<string, unknown>);
    } else if (t === "existing") {
      handlers.onExisting?.(ev.analysis as Record<string, unknown>);
    } else if (t === "error") {
      handlers.onError?.(String(ev.message ?? "Unknown error"));
    }
  });
}

export async function streamAnalysisFollowUp(
  token: string,
  projectId: string,
  analysisId: string,
  message: string,
  handlers: {
    onUser?: (message: Record<string, unknown>) => void;
    onDelta?: (text: string) => void;
    onComplete?: (assistantMessage: Record<string, unknown>) => void;
    onError?: (message: string) => void;
  },
  signal?: AbortSignal,
): Promise<void> {
  requireSessionToken(token);
  const response = await fetch(
    `${API_BASE_URL}/analysis/${projectId}/${analysisId}/follow-up/stream`,
    {
      method: "POST",
      headers: {
        ...tokenHeader(token),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ message }),
      signal,
    },
  );
  if (!response.ok) {
    const err = await response.text().catch(() => "");
    throw new Error(err || "Failed to start follow-up stream");
  }
  await consumeSseJsonStream(response, (ev) => {
    const t = ev.type;
    if (t === "user") {
      handlers.onUser?.(ev.message as Record<string, unknown>);
    } else if (t === "delta") {
      handlers.onDelta?.(String(ev.text ?? ""));
    } else if (t === "complete") {
      handlers.onComplete?.(
        ev.assistant_message as Record<string, unknown>,
      );
    } else if (t === "error") {
      handlers.onError?.(String(ev.message ?? "Unknown error"));
    }
  });
}
