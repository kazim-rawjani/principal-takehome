/**
 * Thin console/bash JSON-in / JSON-out CLI adapter over `InvoicingEngine`.
 *
 * Contains zero domain logic (Constitution Principles V & VII). All structured
 * results are emitted to `stdout` as JSON with exit code `0` on success and
 * `1` on domain error or CLI parse error.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { err, type ServiceResult } from "../domain/errors.js";
import type {
  CliBatchCommand,
  DraftInvoiceRequest,
  GetDraftRequest,
  GetInvoiceRequest,
  ListDraftsRequest,
  ListJournalEntriesRequest,
  PostInvoiceRequest,
  WorkspaceData
} from "../domain/types.js";
import { InvoicingEngine } from "../services/invoicing-engine.js";

/** Result of executing one CLI invocation. */
export interface CliExecutionResult {
  exitCode: number;
  stdout: string;
}

interface ParsedArgs {
  command: string;
  fixturePath: string;
  inputJson?: string;
}

function parseArgs(argv: readonly string[]): ServiceResult<ParsedArgs> {
  if (argv.length === 0) {
    return err(
      "INVALID_INPUT",
      "Usage: cli <draft|list-drafts|get-draft|post|get-invoice|list-journals|run> [--fixture <path>] [--input <json>]"
    );
  }

  const command = argv[0]!;
  let fixturePath = "fixture.json";
  let inputJson: string | undefined;

  for (let i = 1; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === "--fixture") {
      const next = argv[i + 1];
      if (!next) {
        return err("INVALID_INPUT", "Missing value for --fixture option.");
      }
      fixturePath = next;
      i += 1;
    } else if (arg === "--input") {
      const next = argv[i + 1];
      if (next === undefined) {
        return err("INVALID_INPUT", "Missing value for --input option.");
      }
      inputJson = next;
      i += 1;
    } else {
      return err("INVALID_INPUT", `Unknown CLI argument: "${arg}".`);
    }
  }

  return { ok: true, data: { command, fixturePath, inputJson } };
}

function dispatchSingleCommand(
  engine: InvoicingEngine,
  command: string,
  payload: unknown
): ServiceResult<unknown> {
  switch (command) {
    case "draft":
      return engine.draftInvoice(payload as DraftInvoiceRequest);
    case "list-drafts":
      return engine.listDrafts(
        payload === undefined ? undefined : (payload as ListDraftsRequest)
      );
    case "get-draft":
      return engine.getDraft(payload as GetDraftRequest);
    case "post":
      return engine.postInvoice(payload as PostInvoiceRequest);
    case "get-invoice":
      return engine.getInvoice(payload as GetInvoiceRequest);
    case "list-journals":
      return engine.listJournalEntries(
        payload === undefined ? undefined : (payload as ListJournalEntriesRequest)
      );
    default:
      return err(
        "INVALID_INPUT",
        `Unknown command "${command}". Supported commands: draft, list-drafts, get-draft, post, get-invoice, list-journals, run.`
      );
  }
}

/**
 * Executes a CLI command (`draft`, `list-drafts`, `get-draft`, `post`,
 * `get-invoice`, `list-journals`, or stateful batch `run`) against an
 * in-memory `InvoicingEngine` loaded from `--fixture`.
 *
 * @param argv - CLI arguments excluding node executable and script path.
 * @param stdinText - Optional JSON payload piped via stdin when `--input` is omitted.
 * @returns Exit code (`0` on success, `1` on failure) and formatted JSON `stdout`.
 */
export function runCli(
  argv: readonly string[],
  stdinText = ""
): CliExecutionResult {
  const parsedArgs = parseArgs(argv);
  if (!parsedArgs.ok) {
    return { exitCode: 1, stdout: JSON.stringify(parsedArgs, null, 2) };
  }

  const { command, fixturePath, inputJson } = parsedArgs.data;

  let workspace: WorkspaceData;
  try {
    const rawFixture = readFileSync(resolve(process.cwd(), fixturePath), "utf-8");
    workspace = JSON.parse(rawFixture) as WorkspaceData;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      exitCode: 1,
      stdout: JSON.stringify(
        err("INVALID_WORKSPACE_DATA", `Failed to load fixture "${fixturePath}": ${message}`),
        null,
        2
      )
    };
  }

  const engineResult = InvoicingEngine.fromJson(workspace);
  if (!engineResult.ok) {
    return { exitCode: 1, stdout: JSON.stringify(engineResult, null, 2) };
  }
  const engine = engineResult.data;

  const rawPayload = inputJson ?? stdinText.trim();
  let parsedPayload: unknown;
  if (rawPayload.length === 0) {
    parsedPayload =
      command === "list-drafts" || command === "list-journals" ? {} : undefined;
  } else {
    try {
      parsedPayload = JSON.parse(rawPayload) as unknown;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        exitCode: 1,
        stdout: JSON.stringify(
          err("INVALID_INPUT", `Invalid JSON input: ${message}`),
          null,
          2
        )
      };
    }
  }

  if (command === "run") {
    if (!Array.isArray(parsedPayload)) {
      return {
        exitCode: 1,
        stdout: JSON.stringify(
          err("INVALID_INPUT", "Batch `run` input must be a JSON array of command objects."),
          null,
          2
        )
      };
    }

    const results: ServiceResult<unknown>[] = [];
    for (const item of parsedPayload as CliBatchCommand[]) {
      if (!item || typeof item !== "object" || typeof item.command !== "string") {
        results.push(
          err("INVALID_INPUT", "Each batch item must be an object with a string `command` field.")
        );
        continue;
      }
      results.push(dispatchSingleCommand(engine, item.command, item.payload));
    }

    const allOk = results.every((res) => res.ok);
    return {
      exitCode: allOk ? 0 : 1,
      stdout: JSON.stringify(results, null, 2)
    };
  }

  const result = dispatchSingleCommand(engine, command, parsedPayload);
  return {
    exitCode: result.ok ? 0 : 1,
    stdout: JSON.stringify(result, null, 2)
  };
}

function isExecutedDirectly(): boolean {
  if (!process.argv[1]) {
    return false;
  }
  return resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
}

if (isExecutedDirectly()) {
  let stdinText = "";
  if (!process.stdin.isTTY && !process.argv.includes("--input")) {
    try {
      stdinText = readFileSync(0, "utf-8");
    } catch {
      stdinText = "";
    }
  }
  const { exitCode, stdout } = runCli(process.argv.slice(2), stdinText);
  process.stdout.write(`${stdout}\n`);
  process.exitCode = exitCode;
}
