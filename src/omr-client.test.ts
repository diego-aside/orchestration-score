import assert from "node:assert/strict";
import test from "node:test";
import { createOmrJob, omrStageIndex, OmrClientError } from "./omr-client.ts";

const job = {
  job_id: "a".repeat(32), status: "queued", stage: "queued", filename: "score.png",
  page_count: 1, pages: [{ page: 1, status: "queued", error: null }],
  error: null, result: null, created_at: "", updated_at: "",
};

test("createOmrJob posts multipart form with pages", async () => {
  let seen: { url: string; body: FormData } | null = null;
  const fetchFn = (async (url: string, init: RequestInit) => {
    seen = { url, body: init.body as FormData };
    return new Response(JSON.stringify(job), { status: 202, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  const result = await createOmrJob(new File(["x"], "score.png"), [{ page: 1, rotation: 0 }], fetchFn);
  assert.equal(result.job_id, job.job_id);
  assert.match(seen!.url, /\/omr\/jobs$/);
  assert.equal(seen!.body.get("pages"), JSON.stringify([{ page: 1, rotation: 0 }]));
});

test("createOmrJob maps network failure to sidecar_unreachable", async () => {
  const fetchFn = (async () => { throw new Error("down"); }) as typeof fetch;
  await assert.rejects(
    createOmrJob(new File(["x"], "score.png"), [], fetchFn),
    (e: unknown) => e instanceof OmrClientError && e.reason === "sidecar_unreachable",
  );
});

test("omrStageIndex maps statuses to processing stages", () => {
  assert.equal(omrStageIndex("queued"), 0);
  assert.equal(omrStageIndex("preparing"), 0);
  assert.equal(omrStageIndex("recognizing"), 1);
  assert.equal(omrStageIndex("validating"), 2);
  assert.equal(omrStageIndex("ready"), 4);
  assert.equal(omrStageIndex("needs_review"), 4);
  assert.equal(omrStageIndex("failed"), -1);
});
