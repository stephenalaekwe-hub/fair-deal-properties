// ══════════════════════════════════════════════════════════════════════════════
// FAIR DEAL PROPERTIES LTD - LOCAL FALLBACK STAFF STORE (NON-DB DEV ONLY)
// In production (DATABASE_URL set), PostgreSQL `users` is the sole source of truth.
// ══════════════════════════════════════════════════════════════════════════════

import fs from 'node:fs';
import path from 'node:path';

export interface AgentUser {
  id: string;
  name: string;
  email: string;
  role: 'SUPER_ADMIN' | 'ADMIN' | 'AGENT';
  phone?: string;
  password?: string;
  active: boolean;
  createdAt: string;
  _count?: {
    assignedInspections: number;
    assignedListings: number;
  };
}

export const INITIAL_TEST_AGENTS: AgentUser[] = [
  {
    id: 'admin-principal-01',
    name: 'Sir Stephen Alaekwe (Principal Admin)',
    email: 'stephen@fdealproperties.com',
    role: 'SUPER_ADMIN',
    phone: '+2349049924198',
    active: true,
    createdAt: '2026-01-10T08:00:00Z',
    _count: { assignedInspections: 0, assignedListings: 0 },
  },
];

let inMemoryCache: AgentUser[] | null = null;

function getStoreFilePaths(): string[] {
  const cwd = process.cwd();
  return [
    path.join(cwd, 'src', 'data', 'agents.json'),
    path.join(cwd, 'client', 'src', 'data', 'agents.json'),
    path.join(cwd, '.fdp-data', 'agents.json'),
    path.join(cwd, 'client', '.fdp-data', 'agents.json'),
  ];
}

function loadAgentsFromDisk(): AgentUser[] {
  const filePaths = getStoreFilePaths();
  let loadedAgents: AgentUser[] | null = null;

  for (const fp of filePaths) {
    try {
      if (fs.existsSync(/* turbopackIgnore: true */ fp)) {
        const raw = fs.readFileSync(/* turbopackIgnore: true */ fp, 'utf-8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          loadedAgents = parsed;
          break;
        }
      }
    } catch {
      // Continue to next path
    }
  }

  const agents: AgentUser[] =
    loadedAgents && loadedAgents.length > 0 ? [...loadedAgents] : [...INITIAL_TEST_AGENTS];

  for (const ag of agents) {
    if (ag.id === 'admin-fallback-01' || ag.email.toLowerCase() === 'admin@fdealproperties.com') {
      ag.email = 'stephen@fdealproperties.com';
      if (!ag.name || ag.name === 'FDP Principal Admin') {
        ag.name = 'Sir Stephen Alaekwe (Principal Admin)';
      }
    }
  }

  const hasAdmin = agents.some((a) => a.email.toLowerCase() === 'stephen@fdealproperties.com');
  if (!hasAdmin) {
    agents.unshift({ ...INITIAL_TEST_AGENTS[0] });
  }

  inMemoryCache = agents;
  return agents;
}

function saveAgentsToDisk(agents: AgentUser[]): void {
  inMemoryCache = [...agents];
  const filePaths = getStoreFilePaths();
  const serialized = JSON.stringify(agents, null, 2);

  for (const fp of filePaths) {
    try {
      const dir = path.dirname(fp);
      if (!fs.existsSync(/* turbopackIgnore: true */ dir)) {
        fs.mkdirSync(/* turbopackIgnore: true */ dir, { recursive: true });
      }
      fs.writeFileSync(/* turbopackIgnore: true */ fp, serialized, 'utf-8');
    } catch {
      // Non-fatal, try next path
    }
  }
}

export function getTestAgents(): AgentUser[] {
  if (!inMemoryCache) {
    return loadAgentsFromDisk();
  }
  return [...inMemoryCache];
}

export function getTestAgentByEmail(email: string): AgentUser | null {
  const norm = email.toLowerCase().trim();
  const agents = getTestAgents();
  return agents.find((a) => a.email.toLowerCase() === norm) || null;
}

export function updateTestAgentStatus(idOrEmail: string, active: boolean): AgentUser | null {
  const norm = idOrEmail.toLowerCase().trim();
  const agents = getTestAgents();
  const agent = agents.find((a) => a.id.toLowerCase() === norm || a.email.toLowerCase() === norm);
  if (agent) {
    agent.active = active;
    saveAgentsToDisk(agents);
    return { ...agent };
  }
  return null;
}

export function updateTestAgentPassword(idOrEmail: string, newPassword: string): AgentUser | null {
  const norm = idOrEmail.toLowerCase().trim();
  const agents = getTestAgents();
  const agent = agents.find((a) => a.id.toLowerCase() === norm || a.email.toLowerCase() === norm);
  if (agent) {
    agent.password = newPassword;
    saveAgentsToDisk(agents);
    return { ...agent };
  }
  return null;
}

export function deleteTestAgent(idOrEmail: string): boolean {
  const norm = idOrEmail.toLowerCase().trim();
  const agents = getTestAgents();
  const next = agents.filter((a) => a.id.toLowerCase() !== norm && a.email.toLowerCase() !== norm);
  if (next.length === agents.length) return false;
  saveAgentsToDisk(next);
  return true;
}

export function addTestAgent(newAgent: Partial<AgentUser>): AgentUser {
  const agents = getTestAgents();
  const existing = agents.find(
    (a) => a.email.toLowerCase() === (newAgent.email || '').toLowerCase().trim()
  );

  if (existing) {
    existing.name = newAgent.name || existing.name;
    existing.phone = newAgent.phone || existing.phone;
    existing.role = (newAgent.role as any) || existing.role;
    existing.active = true;
    if (newAgent.password) existing.password = newAgent.password;
    saveAgentsToDisk(agents);
    return existing;
  }

  const agent: AgentUser = {
    id: newAgent.id || `agent-user-${Date.now().toString(36)}`,
    name: newAgent.name || 'Field Officer',
    email: newAgent.email || `officer-${Date.now().toString(36)}@fdealproperties.com`,
    role: (newAgent.role as any) || 'AGENT',
    phone: newAgent.phone || '+2348000000000',
    password: newAgent.password,
    active: true,
    createdAt: new Date().toISOString(),
    _count: { assignedInspections: 0, assignedListings: 0 },
  };

  agents.push(agent);
  saveAgentsToDisk(agents);
  return agent;
}
