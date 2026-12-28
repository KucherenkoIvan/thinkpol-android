/** A refusal's code, and what it says besides. */
export type Failure = { code: string; details: string[] };

const WORDS: Record<string, string> = {
  already_in_space: 'Already in a space',
  apply_failed: 'Settings not applied',
  bad_address_rule: 'Not an address',
  bad_link: 'Not a whole join link',
  bad_name: 'Name: small letters, digits and dashes',
  dns_no_answer: 'Most names don’t resolve',
  dns_no_upstream: 'Some names may not resolve',
  dns_upstreams_stale: 'Some names may not resolve',
  dns_not_protected: 'DNS may go around the tunnel',
  entries_skipped: 'Some of the space can’t be used',
  exit_node_no_handshake: 'The exit node doesn’t answer',
  files_elsewhere: 'Started with other files',
  host_not_restored: 'Disconnected, but not all put back',
  'kill_switch_not_enforced: remove_failed': 'Kill switch still in place',
  kill_switch_not_enforced: 'Kill switch not in place',
  fallback_only: 'Only for when the others fail',
  isolation_mismatch: 'The space has this phone as a server',
  no_exit: 'No exit offered',
  no_space: 'In no space',
  not_running: 'Not running',
  nothing_asked: 'Turn one of the two on',
  route_table_not_enforced: 'Traffic may go around the tunnel',
  rule_chain_unavailable: 'A rule’s exit is missing',
  space_names_not_resolved: 'Names in the space may not resolve',
  split_tunnel_incomplete: 'Split tunnel not in place',
  split_tunnel_not_enforced: 'Split tunnel not in place',
  split_tunnel_unavailable: 'The space can’t do this split tunnel',
  start_failed: 'Can’t connect',
  unknown_exit: 'Exit no longer offered',
  vpn_not_allowed: 'VPN not allowed',
};

/** A code of the agent's in a few words, with its detail if it has one. */
function words(code: string, detail: string): string {
  const known = WORDS[`${code}: ${detail}`] ?? WORDS[code];
  // The other details say it again, or are the agent's own words.
  if (known) return code === 'start_failed' && detail ? `${known}: ${detail.replaceAll('_', ' ')}` : known;
  const text = code.replaceAll('_', ' ');
  const said = text.charAt(0).toUpperCase() + text.slice(1);
  return detail ? `${said}: ${detail.trim()}` : said;
}

export function failureText({ code, details }: Failure): string {
  return words(code, details.join(', '));
}

/** A problem of the status, which has its detail after a colon. */
export function problemText(problem: string): string {
  const colon = problem.indexOf(':');
  return colon < 0 ? words(problem, '') : words(problem.slice(0, colon), problem.slice(colon + 1));
}

/**
 * A string of the agent's or a link's as it may be shown: no control characters,
 * and none that hide or turn others around, which could make a line read as another.
 */
export function clean(text: string): string {
  return Array.from(text.replace(/[\p{Cc}\u00ad\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/gu, ''))
    .slice(0, 100)
    .join('');
}

/** The phone's model as a space takes a name: small letters, digits and dashes. */
export function machineName(model: string): string {
  const dashed = model.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-');
  return dashed.replace(/^-/, '').slice(0, 63).replace(/-+$/, '');
}

/** `Jan 3 at 01:40` */
export function dateText(date: Date): string {
  const day = date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const two = (n: number) => String(n).padStart(2, '0');
  return `${day} at ${two(date.getHours())}:${two(date.getMinutes())}`;
}
