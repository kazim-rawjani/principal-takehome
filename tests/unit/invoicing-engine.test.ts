import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { runCli } from "../../src/cli/index.js";
import type { WorkspaceData } from "../../src/domain/types.js";
import { InvoicingEngine } from "../../src/services/invoicing-engine.js";

const FIXTURE_DATA = JSON.parse(
  readFileSync(resolve(process.cwd(), "fixture.json"), "utf-8")
) as WorkspaceData;

describe("InvoicingEngine facade & CLI adapter", () => {
  it("supports fromJson, draftInvoice, listDrafts, and getDraft end to end", () => {
    const engineRes = InvoicingEngine.fromJson(FIXTURE_DATA);
    expect(engineRes.ok).toBe(true);
    if (!engineRes.ok) return;
    const engine = engineRes.data;

    const draftA = engine.draftInvoice({
      project_id: "PRJ-A",
      start_date: "2026-04-01",
      end_date: "2026-04-14"
    });
    expect(draftA.ok).toBe(true);
    if (!draftA.ok || draftA.data.outcome !== "drafted") return;
    expect(draftA.data.invoice.id).toBe("INV-1042");
    expect(draftA.data.invoice.amount_due).toBe(376.25);

    const draftB = engine.draftInvoice({
      project_id: "PRJ-B",
      start_date: "2026-04-01",
      end_date: "2026-04-14"
    });
    expect(draftB.ok).toBe(true);
    if (!draftB.ok || draftB.data.outcome !== "drafted") return;
    expect(draftB.data.invoice.id).toBe("INV-1043");
    expect(draftB.data.invoice.amount_due).toBe(-2500);

    const list = engine.listDrafts();
    expect(list.ok).toBe(true);
    if (!list.ok) return;
    expect(list.data.drafts).toHaveLength(2);

    const detail = engine.getDraft({ invoice_id: "INV-1042" });
    expect(detail.ok).toBe(true);
    if (!detail.ok) return;
    expect(detail.data.invoice.lines).toHaveLength(12);
  });

  it("propagates INVALID_WORKSPACE_DATA when fromJson receives invalid data", () => {
    const bad = { ...structuredClone(FIXTURE_DATA), client: undefined, clients: [] };
    const res = InvoicingEngine.fromJson(bad);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("INVALID_WORKSPACE_DATA");
    }
  });

  it("dispatches single CLI commands (`draft`, `list-drafts`, `get-draft`) via --input and stdin", () => {
    const draftRun = runCli([
      "draft",
      "--fixture",
      "fixture.json",
      "--input",
      JSON.stringify({
        project_id: "PRJ-A",
        start_date: "2026-04-01",
        end_date: "2026-04-14"
      })
    ]);
    expect(draftRun.exitCode).toBe(0);
    const draftParsed = JSON.parse(draftRun.stdout);
    expect(draftParsed.ok).toBe(true);
    expect(draftParsed.data.invoice.amount_due).toBe(376.25);

    // Stdin input path
    const stdinRun = runCli(
      ["draft", "--fixture", "fixture.json"],
      JSON.stringify({
        project_id: "PRJ-B",
        start_date: "2026-04-01",
        end_date: "2026-04-14"
      })
    );
    expect(stdinRun.exitCode).toBe(0);
    expect(JSON.parse(stdinRun.stdout).data.invoice.amount_due).toBe(-2500);

    // list-drafts on fresh fixture returns empty list
    const listRun = runCli(["list-drafts", "--fixture", "fixture.json"]);
    expect(listRun.exitCode).toBe(0);
    expect(JSON.parse(listRun.stdout)).toEqual({ ok: true, data: { drafts: [] } });

    // get-draft on posted INV-1041 returns exitCode 1 with INVOICE_NOT_DRAFT
    const postedRun = runCli([
      "get-draft",
      "--fixture",
      "fixture.json",
      "--input",
      JSON.stringify({ invoice_id: "INV-1041" })
    ]);
    expect(postedRun.exitCode).toBe(1);
    expect(JSON.parse(postedRun.stdout).error.code).toBe("INVOICE_NOT_DRAFT");
  });

  it("executes stateful multi-step CLI `run` batch sessions against one in-memory engine", () => {
    const batchInput = JSON.stringify([
      {
        command: "draft",
        payload: {
          project_id: "PRJ-A",
          start_date: "2026-04-01",
          end_date: "2026-04-14"
        }
      },
      {
        command: "draft",
        payload: {
          project_id: "PRJ-B",
          start_date: "2026-04-01",
          end_date: "2026-04-14"
        }
      },
      { command: "list-drafts", payload: {} },
      { command: "get-draft", payload: { invoice_id: "INV-1042" } },
      { command: "get-draft", payload: { invoice_id: "INV-1043" } }
    ]);

    const res = runCli(["run", "--fixture", "fixture.json", "--input", batchInput]);
    expect(res.exitCode).toBe(0);
    const parsed = JSON.parse(res.stdout);
    expect(parsed).toHaveLength(5);
    expect(parsed[2].data.drafts.map((d: { id: string }) => d.id)).toEqual([
      "INV-1042",
      "INV-1043"
    ]);
    expect(parsed[3].data.invoice.amount_due).toBe(376.25);
    expect(parsed[4].data.invoice.amount_due).toBe(-2500);
  });

  it("returns exitCode 1 and structured error JSON for malformed CLI args or invalid JSON", () => {
    const noArgs = runCli([]);
    expect(noArgs.exitCode).toBe(1);
    expect(JSON.parse(noArgs.stdout).ok).toBe(false);

    const badJson = runCli(["draft", "--fixture", "fixture.json", "--input", "{bad"]);
    expect(badJson.exitCode).toBe(1);
    expect(JSON.parse(badJson.stdout).error.code).toBe("INVALID_INPUT");

    const badFixture = runCli(["list-drafts", "--fixture", "does-not-exist.json"]);
    expect(badFixture.exitCode).toBe(1);
    expect(JSON.parse(badFixture.stdout).error.code).toBe("INVALID_WORKSPACE_DATA");
  });

  it("returns structured JSON instead of throwing when the fixture invoices or expenses are malformed", () => {
    const dir = mkdtempSync(join(tmpdir(), "ledgerline-cli-"));
    try {
      const nullInvoicePath = join(dir, "null-invoice.json");
      writeFileSync(
        nullInvoicePath,
        JSON.stringify({ ...FIXTURE_DATA, invoices: [null] })
      );
      const nullInvoiceRun = runCli(["list-drafts", "--fixture", nullInvoicePath]);
      expect(nullInvoiceRun.exitCode).toBe(1);
      expect(JSON.parse(nullInvoiceRun.stdout).error.code).toBe("INVALID_WORKSPACE_DATA");

      const expenses = structuredClone(FIXTURE_DATA.expenses);
      delete (expenses[0] as { category?: string }).category;
      const missingCategoryPath = join(dir, "missing-category.json");
      writeFileSync(
        missingCategoryPath,
        JSON.stringify({ ...FIXTURE_DATA, expenses })
      );
      const missingCategoryRun = runCli([
        "draft",
        "--fixture",
        missingCategoryPath,
        "--input",
        JSON.stringify({
          project_id: "PRJ-A",
          start_date: "2026-04-01",
          end_date: "2026-04-30"
        })
      ]);
      expect(missingCategoryRun.exitCode).toBe(1);
      expect(JSON.parse(missingCategoryRun.stdout).error.code).toBe("INVALID_WORKSPACE_DATA");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("supports postInvoice, getInvoice, and listJournalEntries on InvoicingEngine and via CLI commands", () => {
    const engineRes = InvoicingEngine.fromJson(FIXTURE_DATA);
    if (!engineRes.ok) throw new Error("expected valid fixture");
    const engine = engineRes.data;

    const dA = engine.draftInvoice({
      project_id: "PRJ-A",
      start_date: "2026-04-01",
      end_date: "2026-04-14"
    });
    if (!dA.ok || dA.data.outcome !== "drafted") throw new Error("expected draft");

    const postA = engine.postInvoice({ invoice_id: dA.data.invoice.id });
    expect(postA.ok).toBe(true);
    if (!postA.ok) return;
    expect(postA.data.invoice.status).toBe("posted");
    expect(postA.data.journal_entries).toHaveLength(2);

    const fetched = engine.getInvoice({ invoice_id: "INV-1042" });
    expect(fetched.ok && fetched.data.invoice.status).toBe("posted");

    const journals = engine.listJournalEntries({ source: "INV-1042" });
    expect(journals.ok && journals.data.journal_entries).toHaveLength(2);

    // Single CLI commands: get-invoice and list-journals on fixture.json
    const getInvRun = runCli([
      "get-invoice",
      "--fixture",
      "fixture.json",
      "--input",
      JSON.stringify({ invoice_id: "INV-1041" })
    ]);
    expect(getInvRun.exitCode).toBe(0);
    expect(JSON.parse(getInvRun.stdout).data.invoice.status).toBe("posted");

    const listJournalsRun = runCli(["list-journals", "--fixture", "fixture.json"]);
    expect(listJournalsRun.exitCode).toBe(0);
    expect(JSON.parse(listJournalsRun.stdout).data.journal_entries).toHaveLength(2);

    // Single CLI post on already posted INV-1041 returns exitCode 1
    const postAlreadyPosted = runCli([
      "post",
      "--fixture",
      "fixture.json",
      "--input",
      JSON.stringify({ invoice_id: "INV-1041" })
    ]);
    expect(postAlreadyPosted.exitCode).toBe(1);
    expect(JSON.parse(postAlreadyPosted.stdout).error.code).toBe("INVOICE_NOT_DRAFT");

    // Full stateful batch run: draft -> draft -> post -> post -> list-drafts -> get-invoice -> list-journals
    const fullBatch = runCli([
      "run",
      "--fixture",
      "fixture.json",
      "--input",
      JSON.stringify([
        { command: "draft", payload: { project_id: "PRJ-A", start_date: "2026-04-01", end_date: "2026-04-14" } },
        { command: "draft", payload: { project_id: "PRJ-B", start_date: "2026-04-01", end_date: "2026-04-14" } },
        { command: "post", payload: { invoice_id: "INV-1042" } },
        { command: "post", payload: { invoice_id: "INV-1043" } },
        { command: "list-drafts", payload: {} },
        { command: "get-invoice", payload: { invoice_id: "INV-1042" } },
        { command: "list-journals", payload: {} }
      ])
    ]);
    expect(fullBatch.exitCode).toBe(0);
    const results = JSON.parse(fullBatch.stdout);
    expect(results).toHaveLength(7);
    expect(results[2].data.invoice.status).toBe("posted");
    expect(results[2].data.journal_entries).toHaveLength(2);
    expect(results[3].data.invoice.status).toBe("posted");
    expect(results[3].data.journal_entries).toHaveLength(1);
    expect(results[4].data.drafts).toEqual([]);
    expect(results[5].data.invoice.amount_due).toBe(376.25);
    expect(results[6].data.journal_entries).toHaveLength(5);

    // Batch run closed-period error returns non-zero exitCode 1
    const closedBatch = runCli([
      "run",
      "--fixture",
      "fixture.json",
      "--input",
      JSON.stringify([
        { command: "draft", payload: { project_id: "PRJ-A", start_date: "2026-04-01", end_date: "2026-04-14" } },
        { command: "post", payload: { invoice_id: "INV-1042", posting_date: "2026-03-18" } }
      ])
    ]);
    expect(closedBatch.exitCode).toBe(1);
    const closedResults = JSON.parse(closedBatch.stdout);
    expect(closedResults[1].ok).toBe(false);
    expect(closedResults[1].error.code).toBe("ACCOUNTING_PERIOD_CLOSED");
  });
});
