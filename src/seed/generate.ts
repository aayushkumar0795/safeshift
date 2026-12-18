import { Random } from "../random.js";
import * as words from "./words.js";

export type TicketStatus = "open" | "pending" | "solved" | "closed";

export interface TeamRow { id: number; name: string; created_at: Date }
export interface AgentRow { id: number; team_id: number; full_name: string; email: string; is_active: boolean; created_at: Date }
export interface CustomerRow { id: number; full_name: string; email: string; company: string | null; created_at: Date }
export interface TicketRow {
  id: number; customer_id: number; team_id: number; assignee_id: number | null; subject: string;
  status: TicketStatus; priority: number; created_at: Date; updated_at: Date;
}
export interface CommentRow {
  id: number; ticket_id: number; author_agent_id: number | null; author_customer_id: number | null;
  body: string; is_internal: boolean; created_at: Date;
}
export interface TagRow { id: number; name: string }
export interface TicketTagRow { ticket_id: number; tag_id: number }

export interface SeedData {
  teams: TeamRow[];
  agents: AgentRow[];
  customers: CustomerRow[];
  tickets: TicketRow[];
  comments: CommentRow[];
  tags: TagRow[];
  ticketTags: TicketTagRow[];
}

export interface SeedSizes {
  teams: number;
  agents: number;
  customers: number;
  tickets: number;
  tags: number;
  maxCommentsPerTicket: number;
}

/** Every date in the data is measured from this fixed day, never from "now". */
export const DATA_EPOCH = Date.UTC(2026, 0, 1);
const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

/** Row counts for a scale. Scale 1 is about 10,000 tickets and 30,000 comments. */
export function sizesFor(scale: number): SeedSizes {
  if (!(scale > 0) || !Number.isFinite(scale)) throw new RangeError(`scale must be above 0, got ${scale}`);
  const at = (base: number) => Math.max(1, Math.round(base * scale));
  return {
    teams: words.TEAM_NAMES.length,
    agents: Math.max(words.TEAM_NAMES.length, at(48)),
    customers: at(2_000),
    tickets: at(10_000),
    tags: words.TAG_NAMES.length,
    maxCommentsPerTicket: 6,
  };
}

const STATUS_WEIGHTS: ReadonlyArray<{ status: TicketStatus; weight: number }> = [
  { status: "open", weight: 25 },
  { status: "pending", weight: 15 },
  { status: "solved", weight: 35 },
  { status: "closed", weight: 25 },
];

const PRIORITY_WEIGHTS = [
  { priority: 1, weight: 10 },
  { priority: 2, weight: 50 },
  { priority: 3, weight: 30 },
  { priority: 4, weight: 10 },
];

/** Builds the whole data set in memory. Pure: the same seed and scale give equal output. */
export function generateSeedData(seed: number, scale = 1): SeedData {
  const sizes = sizesFor(scale);
  const root = new Random(seed);
  // Each table draws from its own stream, so changing one table's size leaves the others alone.
  const teams = makeTeams(sizes, root.fork(1));
  const agents = makeAgents(sizes, teams, root.fork(2));
  const customers = makeCustomers(sizes, root.fork(3));
  const tags = words.TAG_NAMES.slice(0, sizes.tags).map((name, i) => ({ id: i + 1, name }));
  const tickets = makeTickets(sizes, teams, agents, customers, root.fork(4));
  const comments = makeComments(sizes, tickets, root.fork(5));
  const ticketTags = makeTicketTags(tickets, tags, root.fork(6));
  return { teams, agents, customers, tickets, comments, tags, ticketTags };
}

function makeTeams(sizes: SeedSizes, rng: Random): TeamRow[] {
  return words.TEAM_NAMES.slice(0, sizes.teams).map((name, i) => ({
    id: i + 1,
    name,
    created_at: new Date(DATA_EPOCH - rng.int(200, 400) * DAY_MS),
  }));
}

function personName(rng: Random): { first: string; last: string } {
  return {
    first: rng.pick(words.FIRST_NAMES),
    last: rng.pick(words.SURNAME_STARTS) + rng.pick(words.SURNAME_ENDS),
  };
}

function emailPart(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function makeAgents(sizes: SeedSizes, teams: TeamRow[], rng: Random): AgentRow[] {
  const rows: AgentRow[] = [];
  for (let id = 1; id <= sizes.agents; id++) {
    const { first, last } = personName(rng);
    // The first agents go one per team so that no team is empty.
    const team = id <= teams.length ? (teams[id - 1] as TeamRow) : rng.pick(teams);
    rows.push({
      id,
      team_id: team.id,
      full_name: `${first} ${last}`,
      email: `${emailPart(first)}.${emailPart(last)}.${id}@helpdesk.example`,
      is_active: rng.chance(0.92),
      created_at: new Date(team.created_at.getTime() + rng.int(1, 150) * DAY_MS),
    });
  }
  return rows;
}

function makeCustomers(sizes: SeedSizes, rng: Random): CustomerRow[] {
  const rows: CustomerRow[] = [];
  for (let id = 1; id <= sizes.customers; id++) {
    const { first, last } = personName(rng);
    const company = rng.chance(0.6) ? `${rng.pick(words.COMPANY_FIRST)} ${rng.pick(words.COMPANY_SECOND)}` : null;
    rows.push({
      id,
      full_name: `${first} ${last}`,
      email: `${emailPart(first)}.${emailPart(last)}.${id}@customers.example`,
      company,
      created_at: new Date(DATA_EPOCH + rng.int(0, 180) * DAY_MS + rng.int(0, 1439) * MINUTE_MS),
    });
  }
  return rows;
}

function makeSubject(rng: Random): string {
  return rng
    .pick(words.SUBJECT_TEMPLATES)
    .replace("{verb}", rng.pick(words.SUBJECT_VERBS))
    .replace("{thing}", rng.pick(words.SUBJECT_THINGS))
    .replace(/^./, (c) => c.toUpperCase());
}

function makeTickets(
  sizes: SeedSizes,
  teams: TeamRow[],
  agents: AgentRow[],
  customers: CustomerRow[],
  rng: Random,
): TicketRow[] {
  const agentsByTeam = new Map<number, AgentRow[]>();
  for (const agent of agents) {
    const list = agentsByTeam.get(agent.team_id) ?? [];
    list.push(agent);
    agentsByTeam.set(agent.team_id, list);
  }
  const rows: TicketRow[] = [];
  for (let id = 1; id <= sizes.tickets; id++) {
    const customer = rng.pick(customers);
    const team = rng.pick(teams);
    const status = rng.weighted(STATUS_WEIGHTS, (s) => s.weight).status;
    const teamAgents = agentsByTeam.get(team.id) ?? [];
    // Open tickets are sometimes not yet assigned. Everything else has an owner.
    const unassigned = teamAgents.length === 0 || (status === "open" && rng.chance(0.3));
    const createdAt = customer.created_at.getTime() + rng.int(0, 120) * DAY_MS + rng.int(0, 1439) * MINUTE_MS;
    rows.push({
      id,
      customer_id: customer.id,
      team_id: team.id,
      assignee_id: unassigned ? null : rng.pick(teamAgents).id,
      subject: makeSubject(rng),
      status,
      priority: rng.weighted(PRIORITY_WEIGHTS, (p) => p.weight).priority,
      created_at: new Date(createdAt),
      updated_at: new Date(createdAt + rng.int(5, 20_000) * MINUTE_MS),
    });
  }
  return rows;
}

function makeComments(sizes: SeedSizes, tickets: TicketRow[], rng: Random): CommentRow[] {
  const rows: CommentRow[] = [];
  let id = 1;
  for (const ticket of tickets) {
    const count = rng.int(0, sizes.maxCommentsPerTicket);
    let at = ticket.created_at.getTime();
    for (let i = 0; i < count; i++) {
      at += rng.int(3, 2_000) * MINUTE_MS;
      // Customers write the first comment about half the time; after that it alternates loosely.
      const byCustomer = ticket.assignee_id === null || rng.chance(i === 0 ? 0.5 : 0.4);
      rows.push({
        id: id++,
        ticket_id: ticket.id,
        author_agent_id: byCustomer ? null : ticket.assignee_id,
        author_customer_id: byCustomer ? ticket.customer_id : null,
        body: `${rng.pick(words.COMMENT_OPENERS)} ${rng.pick(words.COMMENT_BODIES)}`,
        is_internal: !byCustomer && rng.chance(0.15),
        created_at: new Date(at),
      });
    }
  }
  return rows;
}

function makeTicketTags(tickets: TicketRow[], tags: TagRow[], rng: Random): TicketTagRow[] {
  const rows: TicketTagRow[] = [];
  for (const ticket of tickets) {
    const count = rng.weighted([{ n: 0, w: 30 }, { n: 1, w: 40 }, { n: 2, w: 20 }, { n: 3, w: 10 }], (x) => x.w).n;
    for (const tag of rng.sample(tags, count)) rows.push({ ticket_id: ticket.id, tag_id: tag.id });
  }
  return rows;
}

export function rowCounts(data: SeedData): Record<keyof SeedData, number> {
  return {
    teams: data.teams.length,
    agents: data.agents.length,
    customers: data.customers.length,
    tickets: data.tickets.length,
    comments: data.comments.length,
    tags: data.tags.length,
    ticketTags: data.ticketTags.length,
  };
}
