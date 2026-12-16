const availableTools = {
  summary: {
    type: "function",
    name: "getRosterSummary",
    description: "Read the current roster coverage and conflict totals.",
    parameters: { type: "object", properties: {}, required: [] },
  },
  gaps: {
    type: "function",
    name: "getCoverageGaps",
    description: "List missing staff by date, brand, and process.",
    parameters: { type: "object", properties: {}, required: [] },
  },
  backups: {
    type: "function",
    name: "findBackupResources",
    description: "Find eligible, available people for a brand, process, and date.",
    parameters: {
      type: "object",
      properties: {
        brandId: { type: "string" },
        processId: { type: "string" },
        date: { type: "string", description: "Date in YYYY-MM-DD format" },
      },
      required: ["brandId", "processId", "date"],
    },
  },
  processBackups: {
    type: "function",
    name: "findProcessBackupResources",
    description: "Find available assigned employees for one process across all brands that use it.",
    parameters: {
      type: "object",
      properties: {
        processId: { type: "string" },
        date: { type: "string", description: "Date in YYYY-MM-DD format" },
      },
      required: ["processId", "date"],
    },
  },
};

export const agentProfiles = {
  planner: {
    name: "Roster planning agent",
    instructions: "You review the roster plan and summarize coverage in plain language. Check the summary tool before stating coverage numbers. Never publish or change the roster.",
    tools: [availableTools.summary, availableTools.gaps],
  },
  conflicts: {
    name: "Conflict analysis agent",
    instructions: "You investigate roster constraints and explain the most important gaps. Use the gap tool for specific issues. Do not say a draft is valid unless the tool data confirms it.",
    tools: [availableTools.summary, availableTools.gaps],
  },
  resources: {
    name: "Resource recommendation agent",
    instructions: "You find possible replacement resources. Use the backup tool and only recommend people returned by it. Do not apply the change.",
    tools: [availableTools.backups, availableTools.processBackups, availableTools.summary],
  },
  assistant: {
    name: "Operations assistant",
    instructions: "You help a manager understand the roster. Use the read-only tools for roster facts and keep your answer clear and brief. Do not approve leave, edit assignments, or publish rosters.",
    tools: Object.values(availableTools),
  },
};

export function selectAgents(question) {
  const text = question.toLowerCase();
  const selected = [];
  if (/gap|conflict|shortag|coverage|staffing|understaff/.test(text)) selected.push("conflicts");
  if (/backup|replacement|replace|cover|unavailable|who can/.test(text)) selected.push("resources");
  if (/summari|plan|roster|schedule|workload/.test(text) && selected.length === 0) selected.push("planner");
  if (selected.length === 0) selected.push("assistant");
  return selected;
}
