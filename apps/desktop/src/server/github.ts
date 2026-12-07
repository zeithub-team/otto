/**
 * The agent's `github` tool: reads the pull request of the current branch, its CI
 * checks, the log of a failed run and review comments through the GitHub CLI (`gh`,
 * signed in by the user). It only reads; pushing and opening a PR go through
 * run_command (`git push`, `gh pr create`), which asks the user first.
 */
import { spawnSync } from 'child_process';

function gh(root: string, args: string[]): { ok: boolean; out: string } {
  const r = spawnSync('gh', args, { cwd: root, encoding: 'utf8', timeout: 60_000, windowsHide: true, maxBuffer: 32 * 1024 * 1024 });
  if (r.error) {
    const missing = (r.error as NodeJS.ErrnoException).code === 'ENOENT';
    return { ok: false, out: missing ? 'GitHub CLI (gh) is not installed. Install it (Services → Tools) and run `gh auth login`.' : r.error.message };
  }
  return { ok: r.status === 0, out: `${r.stdout ?? ''}${r.status === 0 ? '' : r.stderr ?? ''}`.trim() };
}

const tail = (text: string, n = 12_000): string => (text.length > n ? '…\n' + text.slice(-n) : text);

export function runGithubTool(root: string, name: string, params: Record<string, unknown>): string | null {
  if (name !== 'github') return null;
  const action = String(params.action ?? '');
  const pr = params.pr !== undefined && params.pr !== null && String(params.pr).trim() ? [String(params.pr).trim()] : [];

  if (action === 'pr_status') {
    const r = gh(root, ['pr', 'view', ...pr, '--json', 'number,title,state,url,headRefName,baseRefName,isDraft,mergeable,reviewDecision,statusCheckRollup']);
    if (!r.ok) return `No pull request found for this branch (or gh failed): ${r.out}`;
    try {
      const d = JSON.parse(r.out) as Record<string, unknown>;
      const checks = (Array.isArray(d.statusCheckRollup) ? d.statusCheckRollup : []) as Array<Record<string, unknown>>;
      const lines = checks.map((c) => `- ${c.name ?? c.context}: ${c.conclusion || c.state || c.status}`);
      return `PR #${d.number} ${d.title} (${d.state}${d.isDraft ? ', draft' : ''}) ${d.url}\n${d.headRefName} → ${d.baseRefName}; mergeable: ${d.mergeable}; review: ${d.reviewDecision || 'none'}\nChecks:\n${lines.join('\n') || '- none'}`;
    } catch {
      return r.out;
    }
  }

  if (action === 'failed_logs') {
    const runs = gh(root, ['run', 'list', '--limit', '10', '--json', 'databaseId,name,conclusion,headBranch,status', ...(params.branch ? ['--branch', String(params.branch)] : [])]);
    if (!runs.ok) return `gh run list failed: ${runs.out}`;
    let failed: Record<string, unknown> | undefined;
    try { failed = (JSON.parse(runs.out) as Array<Record<string, unknown>>).find((x) => x.conclusion === 'failure'); } catch { /* fall through */ }
    if (!failed) return 'No failed workflow run among the last 10.';
    const log = gh(root, ['run', 'view', String(failed.databaseId), '--log-failed']);
    return `Failed run "${failed.name}" (#${failed.databaseId}, branch ${failed.headBranch}):\n${tail(log.out)}`;
  }

  if (action === 'review_comments') {
    const view = gh(root, ['pr', 'view', ...pr, '--json', 'number,reviews,comments']);
    if (!view.ok) return `No pull request found (or gh failed): ${view.out}`;
    const d = JSON.parse(view.out) as { number: number; reviews?: Array<Record<string, unknown>>; comments?: Array<Record<string, unknown>> };
    const inline = gh(root, ['api', `repos/{owner}/{repo}/pulls/${d.number}/comments`, '--jq', '.[] | "- \\(.user.login) \\(.path):\\(.line // .original_line): \\(.body)"']);
    const reviews = (d.reviews ?? []).filter((r) => String(r.body ?? '').trim()).map((r) => `- ${(r.author as { login?: string })?.login ?? '?'} (${r.state}): ${r.body}`);
    const comments = (d.comments ?? []).map((c) => `- ${(c.author as { login?: string })?.login ?? '?'}: ${c.body}`);
    return tail(`PR #${d.number}\nReviews:\n${reviews.join('\n') || '- none'}\nComments:\n${comments.join('\n') || '- none'}\nCode comments:\n${inline.ok && inline.out ? inline.out : '- none'}`);
  }

  return "Usage: github action = pr_status | failed_logs | review_comments (optional pr: number or branch). To push or open a PR use run_command: git push, gh pr create --fill";
}
