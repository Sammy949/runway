// Attribute team credits to projects using only meters measured per project.
// Whatever cannot be measured per project stays in an explicit "unattributed" bucket.

import { bandwidthCredits, deployCredits, requestCredits } from "./credits.ts";

export type ProjectMeters = {
  projectId: string;
  prodDeploys: number; // billable production deploys in the window
  bandwidthBytes: number | null; // null = not measured
  requests: number | null; // null = not measured
  agentCredits?: number | null;
};

export type ProjectAttribution = {
  projectId: string;
  deployCredits: number;
  bandwidthCredits: number | null;
  requestCredits: number | null;
  agentCredits: number | null;
  attributed: number; // sum of measured meters
  share: number; // attributed / teamTotal (0 when teamTotal is 0)
  estimatedShareOfUnattributed: number; // labelled estimate, proportional to attributed
};

export type Attribution = {
  teamTotal: number;
  attributedTotal: number;
  unattributed: number; // max(0, residual)
  residual: number; // teamTotal - attributedTotal; negative means per-project meters over-count (timing or rounding)
  projects: ProjectAttribution[]; // sorted by attributed, descending
};

export function attribute(teamTotal: number, meters: ProjectMeters[]): Attribution {
  const projects = meters.map((m) => {
    const dc = deployCredits(m.prodDeploys);
    const bc = m.bandwidthBytes === null ? null : bandwidthCredits(m.bandwidthBytes);
    const rc = m.requests === null ? null : requestCredits(m.requests);
    const ac = m.agentCredits ?? null;
    const attributed = dc + (bc ?? 0) + (rc ?? 0) + (ac ?? 0);
    return { projectId: m.projectId, deployCredits: dc, bandwidthCredits: bc, requestCredits: rc, agentCredits: ac, attributed, share: 0, estimatedShareOfUnattributed: 0 };
  });
  const attributedTotal = projects.reduce((s, p) => s + p.attributed, 0);
  const residual = teamTotal - attributedTotal;
  const unattributed = Math.max(0, residual);
  for (const p of projects) {
    p.share = teamTotal > 0 ? p.attributed / teamTotal : 0;
    p.estimatedShareOfUnattributed = attributedTotal > 0 ? unattributed * (p.attributed / attributedTotal) : 0;
  }
  projects.sort((a, b) => b.attributed - a.attributed);
  return { teamTotal, attributedTotal, unattributed, residual, projects };
}
