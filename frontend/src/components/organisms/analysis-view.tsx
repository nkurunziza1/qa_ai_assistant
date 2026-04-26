import { Badge } from "../atoms/badge";

interface AnalysisViewProps {
  analysis: {
    risk_level: string;
    affected_features: string[];
    ui_navigation_steps: string[];
    api_test_steps: string[];
    commit_sha: string;
    commit_message?: string;
    tester_roadmap?: string[];
    guide_offer?: string;
  } | null;
}

export function AnalysisView({ analysis }: AnalysisViewProps) {
  if (!analysis) {
    return (
      <div className="bg-transparent p-0 text-[15px] leading-relaxed">
        <p className="text-sm text-muted-foreground">
          No analysis yet. Select a project and click Get Analysis.
        </p>
      </div>
    );
  }

  const msg = analysis.commit_message?.trim();
  const commitBadge =
    msg && msg.length > 0
      ? `${msg.length > 72 ? `${msg.slice(0, 69)}…` : msg} · ${analysis.commit_sha.slice(0, 8)}`
      : `Commit: ${analysis.commit_sha.slice(0, 8)}`;

  return (
    <div className="space-y-6 rounded-2xl bg-sidebar px-4 py-5 text-[15px] leading-[1.65] tracking-normal text-neutral-950 dark:text-white sm:px-5">
      <div className="flex flex-wrap gap-x-3 gap-y-1 items-baseline">
        <Badge
          className="text-neutral-800 dark:text-white/90"
          label={`Risk: ${analysis.risk_level}`}
        />
        <Badge className="text-neutral-800 dark:text-white/90" label={commitBadge} />
      </div>

      {(analysis.tester_roadmap?.length || analysis.guide_offer) ? (
        <section className="space-y-3">
          <h4 className="text-[0.8125rem] font-semibold uppercase tracking-wide text-neutral-700 dark:text-white/80">
            How to use this plan
          </h4>
          {analysis.tester_roadmap?.length ? (
            <ol className="list-none space-y-2.5 text-[15px]">
              {analysis.tester_roadmap.map((item, i) => (
                <li key={`${i}-${item.slice(0, 48)}`} className="flex gap-3">
                  <span className="w-6 shrink-0 text-right font-mono text-[13px] tabular-nums text-neutral-600 dark:text-white/75">
                    {i + 1}
                  </span>
                  <span className="min-w-0 leading-relaxed text-neutral-950 dark:text-white">{item}</span>
                </li>
              ))}
            </ol>
          ) : null}
          {analysis.guide_offer ? (
            <p className="mt-4 pt-1 text-[15px] leading-relaxed italic text-neutral-900 dark:text-white/95">
              {analysis.guide_offer}
            </p>
          ) : null}
        </section>
      ) : null}

      <section className="space-y-2">
        <h4 className="mb-2 text-[0.8125rem] font-semibold uppercase tracking-wide text-neutral-700 dark:text-white/80">
          Affected Features
        </h4>
        <ul className="list-disc space-y-1.5 pl-5 text-[15px] leading-relaxed text-neutral-950 dark:text-white">
          {analysis.affected_features.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </section>

      <section className="space-y-2">
        <h4 className="mb-2 text-[0.8125rem] font-semibold uppercase tracking-wide text-neutral-700 dark:text-white/80">
          UI Navigation Steps
        </h4>
        <ol className="list-decimal space-y-1.5 pl-5 text-[15px] leading-relaxed text-neutral-950 dark:text-white">
          {analysis.ui_navigation_steps.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ol>
      </section>

      <section className="space-y-2">
        <h4 className="mb-2 text-[0.8125rem] font-semibold uppercase tracking-wide text-neutral-700 dark:text-white/80">
          API Test Steps (Postman Style)
        </h4>
        <ol className="list-decimal space-y-1.5 pl-5 text-[15px] leading-relaxed text-neutral-950 dark:text-white">
          {analysis.api_test_steps.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ol>
      </section>
    </div>
  );
}
