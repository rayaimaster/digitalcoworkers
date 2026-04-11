"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.JiraClient = exports.ServiceNowClient = void 0;
// ─── ServiceNow ─────────────────────────────────────────────────
class ServiceNowClient {
    instanceUrl;
    username;
    password;
    log;
    constructor(log, config) {
        this.instanceUrl = config?.instanceUrl ?? process.env.SN_INSTANCE_URL ?? "";
        this.username = config?.username ?? process.env.SN_USERNAME ?? "";
        this.password = config?.password ?? process.env.SN_PASSWORD ?? "";
        this.log = log;
        if (!this.instanceUrl || !this.username || !this.password) {
            this.log.warn("ServiceNow credentials not configured — using stub");
        }
    }
    isConfigured() {
        return Boolean(this.instanceUrl && this.username && this.password);
    }
    authHeader() {
        return "Basic " + Buffer.from(`${this.username}:${this.password}`).toString("base64");
    }
    baseUrl() {
        return `${this.instanceUrl.replace(/\/$/, "")}/api/now/table`;
    }
    async ticketCreate(params) {
        if (!this.instanceUrl)
            return this.#stubTicket("INC");
        const body = {
            caller_id: params.caller,
            short_description: params.shortDescription,
            description: params.description,
            priority: String(Math.min(Math.max(params.priority ?? 3, 1), 5)),
            category: params.category ?? "ITIL",
            impact: params.priority === 1 ? "1" : params.priority === 2 ? "2" : "2",
            urgency: String(params.priority ?? 3),
        };
        const response = await fetch(`${this.baseUrl()}/incident`, {
            method: "POST",
            headers: {
                Authorization: this.authHeader(),
                "Content-Type": "application/json",
                Accept: "application/json",
            },
            body: JSON.stringify(body),
        });
        if (!response.ok) {
            const text = await response.text();
            this.log.error({ status: response.status, body: text }, "ServiceNow ticket_create failed");
            throw new Error(`ServiceNow API error: ${response.status}`);
        }
        const data = await response.json();
        return {
            id: data.result.number,
            sysId: data.result.sys_id,
            status: data.result.state,
        };
    }
    async ticketUpdate(sysId, updates) {
        if (!this.instanceUrl)
            return;
        const body = {};
        if (updates.state)
            body.state = updates.state;
        if (updates.assignedTo)
            body.assigned_to = updates.assignedTo;
        if (updates.notes)
            body.work_notes = updates.notes;
        if (updates.priority)
            body.priority = String(updates.priority);
        const response = await fetch(`${this.baseUrl()}/incident/${sysId}`, {
            method: "PATCH",
            headers: {
                Authorization: this.authHeader(),
                "Content-Type": "application/json",
                Accept: "application/json",
            },
            body: JSON.stringify(body),
        });
        if (!response.ok) {
            this.log.error({ status: response.status, sysId }, "ServiceNow ticket_update failed");
            throw new Error(`ServiceNow API error: ${response.status}`);
        }
    }
    async ticketSearch(params) {
        if (!this.instanceUrl)
            return [];
        const queryParts = ["active=true"];
        if (params.query)
            queryParts.push(`short_descriptionLIKE${params.query}`);
        if (params.state)
            queryParts.push(`state=${params.state}`);
        const sysparams = new URLSearchParams({
            sysparm_query: queryParts.join("^"),
            sysparm_limit: String(params.limit ?? 20),
            sysparm_fields: "sys_id,number,state,short_description,priority",
        });
        const response = await fetch(`${this.baseUrl()}/incident?${sysparams}`, {
            headers: { Authorization: this.authHeader(), Accept: "application/json" },
        });
        if (!response.ok)
            return [];
        const data = await response.json();
        return data.result.map((r) => ({
            sysId: r.sys_id,
            number: r.number,
            state: r.state,
            shortDescription: r.short_description ?? "",
            priority: r.priority ?? "3",
        }));
    }
    async ticketClose(sysId, resolutionNote) {
        await this.ticketUpdate(sysId, {
            state: "7", // Resolved
            notes: resolutionNote ?? "Resolved via EntClaw AI",
        });
    }
    #stubTicket(prefix) {
        return { id: `${prefix}-${Date.now().toString(36).toUpperCase()}`, sysId: `stub-${Date.now()}`, status: "open" };
    }
}
exports.ServiceNowClient = ServiceNowClient;
// ─── Jira Service Management ─────────────────────────────────────
class JiraClient {
    jiraUrl;
    email;
    apiToken;
    log;
    constructor(log, config) {
        this.jiraUrl = config?.jiraUrl ?? process.env.JIRA_URL ?? "";
        this.email = config?.email ?? process.env.JIRA_EMAIL ?? "";
        this.apiToken = config?.apiToken ?? process.env.JIRA_API_TOKEN ?? "";
        this.log = log;
        if (!this.jiraUrl || !this.email || !this.apiToken) {
            this.log.warn("Jira credentials not configured — using stub");
        }
    }
    isConfigured() {
        return Boolean(this.jiraUrl && this.email && this.apiToken);
    }
    authHeader() {
        return "Basic " + Buffer.from(`${this.email}:${this.apiToken}`).toString("base64");
    }
    async ticketCreate(params) {
        if (!this.jiraUrl)
            return { id: `JIRA-${Date.now()}`, key: `JIRA-${Date.now()}`, status: "open" };
        const priorityMap = { 1: "Highest", 2: "High", 3: "Medium", 4: "Low", 5: "Lowest" };
        const body = {
            fields: {
                project: { key: process.env.JIRA_PROJECT_KEY ?? "IT" },
                summary: params.summary,
                description: {
                    type: "doc",
                    version: 1,
                    content: [{ type: "paragraph", content: [{ type: "text", text: params.description }] }],
                },
                issuetype: { name: "Incident" },
                priority: { name: priorityMap[params.priority ?? 3] ?? "Medium" },
                labels: params.labels ?? ["entclaw-ai"],
                ...(params.requesterEmail ? { reporter: { emailAddress: params.requesterEmail } } : {}),
            },
        };
        const response = await fetch(`${this.jiraUrl}/rest/api/3/issue`, {
            method: "POST",
            headers: {
                Authorization: this.authHeader(),
                "Content-Type": "application/json",
                Accept: "application/json",
            },
            body: JSON.stringify(body),
        });
        if (!response.ok) {
            const text = await response.text();
            this.log.error({ status: response.status, body: text }, "Jira ticket_create failed");
            throw new Error(`Jira API error: ${response.status}`);
        }
        const data = await response.json();
        return { id: data.id, key: data.key, status: data.fields.status.name };
    }
    async ticketUpdate(issueKey, updates) {
        if (!this.jiraUrl)
            return;
        const transitions = { "in_progress": "4", resolved: "5", closed: "6" };
        if (updates.status && transitions[updates.status]) {
            // Transition
            const body = { transition: { id: transitions[updates.status] } };
            await fetch(`${this.jiraUrl}/rest/api/3/issue/${issueKey}/transitions`, {
                method: "POST",
                headers: { Authorization: this.authHeader(), "Content-Type": "application/json" },
                body: JSON.stringify(body),
            });
        }
    }
    async ticketSearch(params) {
        if (!this.jiraUrl)
            return [];
        const jql = [
            "project=" + (process.env.JIRA_PROJECT_KEY ?? "IT"),
            params.query ? `summary~"${params.query}"` : "",
            params.status ? `status="${params.status}"` : "",
        ].filter(Boolean).join(" AND ");
        const url = `${this.jiraUrl}/rest/api/3/search?jql=${encodeURIComponent(jql)}&maxResults=${params.limit ?? 20}&fields=summary,status,priority`;
        const response = await fetch(url, {
            headers: { Authorization: this.authHeader(), Accept: "application/json" },
        });
        if (!response.ok)
            return [];
        const data = await response.json();
        return data.issues.map((issue) => ({
            key: issue.key,
            summary: issue.fields.summary,
            status: issue.fields.status.name,
            priority: issue.fields.priority.name,
        }));
    }
    async ticketClose(issueKey, resolutionNote) {
        await this.ticketUpdate(issueKey, { status: "closed", comment: resolutionNote });
    }
}
exports.JiraClient = JiraClient;
//# sourceMappingURL=itsm-tools.js.map