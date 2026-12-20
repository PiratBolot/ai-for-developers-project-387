import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { auditOptions, runAuditAgent } from './audit-agent.mjs';

const object = (properties = {}, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const text = maxLength => ({ type: 'string', maxLength });
const tools = [
  { name: 'search', description: 'Search open and closed issues in this audit repository for the validated findings.',
    inputSchema: object() },
  { name: 'publish', description: 'Publish the analyzed findings and journal via gh, reusing exact markers and unchanged results.',
    inputSchema: object({ summary: text(2000), findings: { type: 'array', items: object({
      auditId: text(64), title: text(120), evidence: text(2000), action: text(2000),
      existingIssueNumber: { type: 'integer', minimum: 1 },
    }, ['auditId', 'title', 'evidence', 'action']) } }, ['summary', 'findings']) },
];

export function auditMcp(options) {
  const redact = options.redact ?? (value => value);
  let searched = false;
  let published = false;
  return async ({ id, method, params }) => {
    if (id === undefined) return; // Notifications do not receive a reply.
    const reply = result => ({ jsonrpc: '2.0', id, result });
    if (method === 'initialize') return reply({
      protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'lighthouse-audit', version: '1.0.0' },
    });
    if (method === 'ping') return reply({});
    if (method === 'tools/list') return reply({ tools });
    if (method !== 'tools/call') return { jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } };
    const result = (value, isError) => reply({ content: [{ type: 'text', text: value }], ...(isError && { isError }) });
    try {
      const args = params?.arguments ?? {};
      if (params?.name === 'search' && typeof args === 'object' && !Array.isArray(args) && !Object.keys(args).length) {
        const search = await runAuditAgent({ ...options, phase: 'search' });
        searched = true;
        return result(redact(JSON.stringify(search)));
      }
      if (params?.name !== 'publish') throw new Error('Unknown audit tool or arguments');
      if (!searched) throw new Error('Search successfully before publishing');
      if (published) throw new Error('Publication already attempted; rerun the audit to retry a failed or ambiguous write');
      if (Object.keys(args).some(key => !['summary', 'findings'].includes(key))) throw new Error('Unexpected publication arguments');
      published = true;
      await runAuditAgent({ ...options, phase: 'publish', draft: JSON.parse(redact(JSON.stringify(args))) });
      return result('Audit publication complete; durable links will be verified independently.');
    } catch (error) {
      return result(redact(error.message), true);
    }
  };
}

export async function serveAuditMcp(lines, options) {
  const mcp = auditMcp(options);
  // Serialize calls, including multiple publications proposed in the same model turn.
  for await (const line of lines) {
    try {
      const response = await mcp(JSON.parse(line));
      if (response) console.log(JSON.stringify(response));
    } catch {
      console.log(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Invalid request' } }));
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const options = auditOptions(process.env);
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
  if (process.argv[2] === 'redact-log') {
    for await (const line of lines) console.log(options.redact(line));
  } else await serveAuditMcp(lines, options);
}
